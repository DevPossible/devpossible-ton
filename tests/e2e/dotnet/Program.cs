using DevPossible.Ton;
using System.Text;
using System.Text.Json;

Console.InputEncoding = Encoding.UTF8;
Console.OutputEncoding = new UTF8Encoding(false);

while (Console.ReadLine() is string line)
{
    using var input = JsonDocument.Parse(line);
    var request = input.RootElement;
    TonDocument document;
    try
    {
        document = new TonParser().Parse(request.GetProperty("source").GetString()!, TonParseOptions.Strict);
    }
    catch (TonParseException exception)
    {
        Console.WriteLine(JsonSerializer.Serialize(new { error = exception.Message }));
        continue;
    }
    if (request.TryGetProperty("edit", out var edit))
        document.SetValue("/id", edit.GetString());

    Console.WriteLine(JsonSerializer.Serialize(new
    {
        data = ToData(document.RootObject),
        valid = document.Validate().IsValid,
        text = new TonSerializer().Serialize(document)
    }));
}

static object? ToData(object? value)
{
    if (value is TonValue item) return ToData(item.Value);
    if (value is IEnumerable<TonValue> items) return items.Select(ToData).ToArray();
    if (value is not TonObject obj) return value;
    var fields = obj.Properties.ToDictionary(pair => pair.Key, pair => ToData(pair.Value));
    if (obj.ClassName is not null) fields.Add("_className", obj.ClassName);
    if (obj.Children.Count != 0)
        throw new NotSupportedException("The exchange fixtures require named JSON properties.");
    return fields;
}
