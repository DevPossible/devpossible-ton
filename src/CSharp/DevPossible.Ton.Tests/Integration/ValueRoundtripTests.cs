using FluentAssertions;
using Xunit;

namespace DevPossible.Ton.Tests.Integration
{
    public class ValueRoundtripTests
    {
        private readonly TonParser _parser = new TonParser();

        // @TestID: SER-BASIC-012
        // @TestID: PRS-BASIC-012
        [Fact]
        public void Should_Keep_Undefined_Distinct_From_Null()
        {
            var doc = new TonDocument();
            doc.RootObject["missing"] = TonValue.Parse("undefined");
            doc.RootObject["empty"] = TonValue.Parse("null");
            var options = new TonSerializeOptions { OmitUndefinedValues = false };
            var parsed = _parser.Parse(new TonSerializer().Serialize(doc, options));
            parsed.RootObject["missing"]!.IsUndefined.Should().BeTrue();
            parsed.RootObject["missing"]!.IsNull.Should().BeFalse();
            parsed.RootObject["empty"]!.IsNull.Should().BeTrue();
        }

        // @TestID: PRS-COMPLEX-002
        [Fact]
        public void Should_Keep_Type_Hints_In_Properties_And_Arrays()
        {
            var root = _parser.Parse("{ name = $'John', age = %30, values = ^[%2] }").RootObject;
            root["name"]!.TypeHint.Should().Be('$');
            root["age"]!.TypeHint.Should().Be('%');
            root["values"]!.TypeHint.Should().Be('^');
            root["values"]!.GetArrayElement(0)!.TypeHint.Should().Be('%');
        }

        // @TestID: ARR-ACCESS-001
        [Fact]
        public void Should_Support_Negative_Array_Indices_And_Bounds()
        {
            var values = TonValue.FromArray(10, 20, 30, 40, 50);
            values.GetArrayElement(0)!.ToInt32().Should().Be(10);
            values.GetArrayElement(4)!.ToInt32().Should().Be(50);
            values.GetArrayElement(-1)!.ToInt32().Should().Be(50);
            values.GetArrayElement(-5)!.ToInt32().Should().Be(10);
            values.GetArrayElement(-6).Should().BeNull();
            values.GetArrayElement(10).Should().BeNull();
        }

        // @TestID: MLS-VALID-001
        [Theory]
        [InlineData("\nvalue")]
        [InlineData("value\n")]
        [InlineData("  a\n  b")]
        [InlineData("x\n  \ny")]
        public void Should_Preserve_Significant_Whitespace(string text)
        {
            var doc = new TonDocument();
            doc.SetValue("/data", text);
            _parser.Parse(doc.ToString()).GetValue("/data").Should().Be(text);
        }

        // @TestID: SER-BASIC-015
        [Fact]
        public void Should_Preserve_Date_Precision()
        {
            var instant = new DateTime(2024, 1, 15, 10, 30, 0, DateTimeKind.Utc);
            var doc = new TonDocument();
            doc.SetValue("/created", instant);
            new TonSerializer().Serialize(doc, TonSerializeOptions.Compact)
                .Should().Be("{created = '2024-01-15T10:30:00Z'}");
            doc.SetValue("/created", instant.AddTicks(1234));
            _parser.Parse(doc.ToString()).RootObject["created"]!.ToDateTime().Should().Be(instant.AddTicks(1234));
        }

        // @TestID: PRS-BASIC-007
        [Fact]
        public void Should_Handle_Enum_Names_And_Indices()
        {
            var set = TonValue.Parse("||").Value.Should().BeOfType<TonEnumSet>().Subject;
            set.Add("red");
            set.Add(new TonEnum("2"));
            set.Contains("red").Should().BeTrue();
            set.ContainsIndex(2).Should().BeTrue();
            set.GetIndices().Should().Equal(2);
            set.GetNames().Should().Equal("red");
            TonValue.Parse(set.ToString()).ToString().Should().Be("|red|2|");
            var definition = new TonEnumDefinition("color");
            definition.Values.Add("red");
            definition.GetValueAt(-1).Should().BeNull();
            definition.GetValueAt(0).Should().Be("red");
            definition.GetIndexOf("RED").Should().Be(0);
            definition.GetIndexOf("blue").Should().Be(-1);
        }
    }
}
