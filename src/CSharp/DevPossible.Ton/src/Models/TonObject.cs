using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;

namespace DevPossible.Ton
{
    /// <summary>
    /// Represents a TON object with properties and child objects
    /// </summary>
    public class TonObject
    {
        /// <summary>
        /// The class type of this object (case-insensitive)
        /// </summary>
        public string? ClassName { get; set; }

        /// <summary>
        /// Properties of this object (with optional @ prefix)
        /// </summary>
        public Dictionary<string, TonValue> Properties { get; set; } = new Dictionary<string, TonValue>(StringComparer.OrdinalIgnoreCase);

        /// <summary>
        /// Child objects contained within this object
        /// </summary>
        public List<TonObject> Children { get; set; } = new List<TonObject>();

        /// <summary>
        /// Gets or sets a property value
        /// </summary>
        public TonValue? this[string propertyName]
        {
            get => GetProperty(propertyName);
            set => SetProperty(propertyName, value);
        }

        /// <summary>
        /// Gets a property value, checking both with and without @ prefix
        /// </summary>
        public TonValue? GetProperty(string name)
        {
            if (Properties.TryGetValue(name, out var value))
                return value;

            // Try with @ prefix if not already present
            if (!name.StartsWith("@"))
            {
                var atName = "@" + name;
                if (Properties.TryGetValue(atName, out value))
                    return value;
            }
            // Try without @ prefix if present
            else if (name.StartsWith("@"))
            {
                var plainName = name.Substring(1);
                if (Properties.TryGetValue(plainName, out value))
                    return value;
            }

            return null;
        }

        /// <summary>
        /// Sets a property value
        /// </summary>
        public void SetProperty(string name, TonValue? value)
        {
            if (value == null)
            {
                Properties.Remove(name);
                if (name.StartsWith("@"))
                    Properties.Remove(name.Substring(1));
                else
                    Properties.Remove("@" + name);
            }
            else
            {
                Properties[name] = value;
            }
        }

        /// <summary>
        /// Adds a child object
        /// </summary>
        public void AddChild(TonObject child)
        {
            if (child == null)
                throw new ArgumentNullException(nameof(child));
            Children.Add(child);
        }

        /// <summary>
        /// Gets child objects of a specific class type
        /// </summary>
        public IEnumerable<TonObject> GetChildren(string? className = null)
        {
            if (string.IsNullOrWhiteSpace(className))
                return Children;

            return Children.Where(c =>
                string.Equals(c.ClassName, className, StringComparison.OrdinalIgnoreCase));
        }

        /// <summary>
        /// Gets the first child object of a specific class type
        /// </summary>
        public TonObject? GetChild(string className)
        {
            return GetChildren(className).FirstOrDefault();
        }

        /// <summary>
        /// Gets a value using path segments
        /// </summary>
        internal object? GetValue(string[] segments)
        {
            if (segments.Length == 0)
                return this;

            var property = GetProperty(segments[0]);
            if (segments.Length == 1)
                return property?.Value;

            // Navigate to child object
            var child = property?.Value as TonObject ?? GetChild(segments[0]);
            if (child != null && segments.Length > 1)
            {
                return child.GetValue(segments.Skip(1).ToArray());
            }

            return null;
        }

        /// <summary>
        /// Sets a value using path segments
        /// </summary>
        internal void SetValue(string[] segments, object? value)
        {
            if (segments.Length == 0)
                throw new ArgumentException("Path segments cannot be empty");

            if (segments.Length == 1)
            {
                SetProperty(segments[0], TonValue.From(value));
                return;
            }

            // Navigate or create child object
            var child = GetProperty(segments[0])?.Value as TonObject ?? GetChild(segments[0]);
            if (child == null)
            {
                child = new TonObject { ClassName = segments[0] };
                AddChild(child);
            }

            child.SetValue(segments.Skip(1).ToArray(), value);
        }

        private static bool IsSimpleType(Type type)
        {
            return type.IsPrimitive ||
                   type == typeof(string) ||
                   type == typeof(decimal) ||
                   type == typeof(DateTime) ||
                   type == typeof(DateTimeOffset) ||
                   type == typeof(TimeSpan) ||
                   type == typeof(Guid) ||
                   type.IsEnum ||
                   (type.IsGenericType && type.GetGenericTypeDefinition() == typeof(Nullable<>) && IsSimpleType(type.GetGenericArguments()[0]));
        }

        /// <summary>
        /// Converts this TON object to a typed object.
        /// </summary>
        public T ToObject<T>() where T : new()
        {
            return (T)ToObject(typeof(T));
        }

        private object ToObject(Type type)
        {
            var result = Activator.CreateInstance(type)!;
            foreach (var property in type.GetProperties(BindingFlags.Public | BindingFlags.Instance))
            {
                if (property.SetMethod?.IsPublic != true || property.GetIndexParameters().Length != 0)
                    continue;

                var target = property.PropertyType;
                var value = GetProperty(property.Name);
                if (target != typeof(string) && typeof(IEnumerable).IsAssignableFrom(target))
                {
                    var elements = value?.Value as List<TonValue>
                        ?? GetChildren(property.Name).Select(TonValue.From).ToList();
                    if (value == null && elements.Count == 0)
                        continue;

                    var elementType = target.GetElementType() ?? target.GetGenericArguments().FirstOrDefault() ?? typeof(object);
                    var listType = typeof(List<>).MakeGenericType(elementType);
                    if (!target.IsArray && !target.IsAssignableFrom(listType))
                        continue;

                    var list = (IList)Activator.CreateInstance(listType)!;
                    foreach (var item in elements)
                        list.Add(ConvertValue(item, elementType));

                    if (target.IsArray)
                    {
                        var array = Array.CreateInstance(elementType, list.Count);
                        list.CopyTo(array, 0);
                        property.SetValue(result, array);
                    }
                    else
                    {
                        property.SetValue(result, list);
                    }
                }
                else if (value != null)
                {
                    var converted = ConvertValue(value, target);
                    if (converted == null || target.IsInstanceOfType(converted))
                        property.SetValue(result, converted);
                }
            }
            return result;
        }

        private static object? ConvertValue(TonValue value, Type target)
        {
            if (target == typeof(TonValue))
                return value;
            if (value.Value is TonObject nested && !target.IsInstanceOfType(nested))
                return nested.ToObject(target);
            return value.ConvertTo(target);
        }

        /// <summary>
        /// Creates a TON object from a typed object
        /// </summary>
        public static TonObject FromObject(object obj)
        {
            if (obj == null)
                throw new ArgumentNullException(nameof(obj));

            return FromObject(obj, new List<object>());
        }

        private static TonObject FromObject(object obj, List<object> ancestors)
        {
            if (ancestors.Any(parent => ReferenceEquals(parent, obj)))
                throw new InvalidOperationException("Circular reference in object graph");
            ancestors.Add(obj);
            var tonObject = new TonObject();
            var type = obj.GetType();

            // Set class name from type
            if (char.IsLetter(type.Name[0]) || type.Name[0] == '_')
                tonObject.ClassName = type.Name.Split('`')[0];

            // Map properties
            foreach (var prop in type.GetProperties(BindingFlags.Public | BindingFlags.Instance))
            {
                if (!prop.CanRead)
                    continue;

                // Skip indexers
                if (prop.GetIndexParameters().Length > 0)
                    continue;

                var value = prop.GetValue(obj);
                if (value == null)
                    continue;

                // Check if it's a collection
                if (value is IEnumerable enumerable && !(value is string))
                {
                    // Check if items are simple types (not custom objects)
                    var itemType = value.GetType().IsArray
                        ? value.GetType().GetElementType()
                        : value.GetType().IsGenericType
                            ? value.GetType().GetGenericArguments().FirstOrDefault()
                            : null;

                    if (itemType != null && IsSimpleType(itemType))
                    {
                        // Convert to array property
                        var list = new List<TonValue>();
                        foreach (var item in enumerable)
                        {
                            list.Add(TonValue.From(item));
                        }
                        tonObject.SetProperty(prop.Name, TonValue.From(list));
                    }
                    else
                    {
                        // Complex objects - add as children
                        foreach (var item in enumerable)
                        {
                            if (item != null)
                            {
                                var childObject = FromObject(item, ancestors);
                                childObject.ClassName = prop.Name;
                                tonObject.AddChild(childObject);
                            }
                        }
                    }
                }
                else
                {
                    if (!IsSimpleType(value.GetType()) && value is not TonObject && value is not TonEnum && value is not TonEnumSet && value is not TonValue)
                        value = FromObject(value, ancestors);
                    tonObject.SetProperty(prop.Name, value as TonValue ?? TonValue.From(value));
                }
            }

            ancestors.RemoveAt(ancestors.Count - 1);
            return tonObject;
        }
    }
}
