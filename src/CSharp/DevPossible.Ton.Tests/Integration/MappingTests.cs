using FluentAssertions;
using Xunit;

namespace DevPossible.Ton.Tests.Integration
{
    public class MappingTests
    {
        private readonly TonParser _parser = new TonParser();
        private readonly TonSerializer _serializer = new TonSerializer();

        private class Item
        {
            public long Number { get; set; }
            public string? Label { get; set; }
        }

        private class Model
        {
            public Model? Parent { get; set; }
            public List<Guid> Identifiers { get; set; } = new();
            public double[] Numbers { get; set; } = Array.Empty<double>();
            public List<Item> Items { get; set; } = new();
            public Item[] Children { get; set; } = Array.Empty<Item>();
            public Item? Metadata { get; set; }
        }

        // @TestID: INT-MAPPING-001
        // @TestID: INT-MAPPING-002
        // @TestID: INT-MAPPING-003
        [Fact]
        public void Should_Roundtrip_Primitive_Collections_And_Child_Properties()
        {
            var item = new Item { Number = 1234, Label = "shared" };
            var model = new Model
            {
                Identifiers = new List<Guid> { Guid.Parse("46f31c2a-1986-4f05-b533-1d79f47496d2") },
                Numbers = new[] { 1.25, 2.5 },
                Items = new List<Item> { item, new Item { Number = 98 } },
                Children = new[] { item },
                Metadata = item
            };
            var doc = _parser.Parse(_serializer.Serialize(model));
            doc.RootObject["Identifiers"]!.GetArrayElement(0)!.Type.Should().Be(TonValueType.Guid);
            doc.ToObject<Model>().Should().BeEquivalentTo(model);
        }

        // @TestID: EDG-EDGE-014
        // @TestID: EDG-EDGE-015
        // @TestID: EDG-EDGE-016
        [Fact]
        public void Should_Reject_Circular_References_Without_Rejecting_Reused_Objects()
        {
            var model = new Model();
            model.Parent = new Model { Parent = model };
            Assert.Throws<InvalidOperationException>(() => _serializer.Serialize(model)).Message.Should().Contain("Circular");

            var root = new TonObject();
            root.AddChild(root);
            Assert.Throws<InvalidOperationException>(() => _serializer.Serialize(root)).Message.Should().Contain("Circular");

            var array = new List<TonValue>();
            array.Add(TonValue.From(array));
            var doc = new TonDocument();
            doc.RootObject["data"] = TonValue.From(array);
            Assert.Throws<InvalidOperationException>(() => _serializer.Serialize(doc)).Message.Should().Contain("Circular");
        }

        // @TestID: INT-COMPLEX-001
        [Fact]
        public void Should_Update_An_Existing_Object_Property_By_Path()
        {
            var doc = _parser.Parse("{ metadata = { number = 1 } }");
            doc.GetValue("/metadata/number").Should().Be(1L);
            doc.SetValue("/metadata/number", 3);
            doc.RootObject.Children.Should().BeEmpty();
            _parser.Parse(doc.ToString()).GetValue("/metadata/number").Should().Be(3L);
        }

        // @TestID: INT-BASIC-007
        // @TestID: INT-BASIC-008
        [Fact]
        public async Task Should_Roundtrip_Through_Asynchronous_Stream_APIs()
        {
            using var stream = new MemoryStream();
            var original = _parser.Parse("{ id = 'tie' }");
            await _serializer.SerializeToStreamAsync(original, stream);
            await stream.FlushAsync();
            stream.Position = 0;
            var parsed = await _parser.ParseStreamAsync(stream);
            parsed.GetValue("/id").Should().Be("tie");
            stream.CanRead.Should().BeFalse();
        }

        // @TestID: INT-BASIC-002
        [Theory]
        [InlineData(TonFormatStyle.Pretty)]
        [InlineData(TonFormatStyle.Compact)]
        public void Should_Retain_Header_Null_And_Undefined_When_Formatting(TonFormatStyle style)
        {
            const string source = "#@ tonVersion = '1.0', @schemaFile = 'types.ton'\n{ a = undefined, b = null }";
            var parsed = _parser.Parse(TonFormatter.FormatString(source, style));
            parsed.Header!.TonVersion.Should().Be("1.0");
            parsed.Header.SchemaFile.Should().Be("types.ton");
            parsed.RootObject["a"]!.IsUndefined.Should().BeTrue();
            parsed.RootObject["b"]!.IsNull.Should().BeTrue();
        }
    }
}
