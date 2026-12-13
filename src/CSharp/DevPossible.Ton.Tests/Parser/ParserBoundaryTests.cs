using System.Globalization;
using FluentAssertions;
using Xunit;

namespace DevPossible.Ton.Tests.Parser
{
    public class ParserBoundaryTests
    {
        private readonly TonParser _parser = new TonParser();

        // @TestID: EDG-ERROR-009
        // @TestID: EDG-ERROR-010
        // @TestID: EDG-ERROR-012
        // @TestID: PRS-ERROR-001
        [Theory]
        [InlineData("{\n text = 'oops }", "Unterminated string")]
        [InlineData("{\n text = '''oops }", "Unterminated multi-line string")]
        [InlineData("{\n text = '\\u12GH' }", "Invalid Unicode")]
        [InlineData("{\n text = '''\\u12''' }", "Invalid Unicode")]
        [InlineData("{}\n /*", "Unterminated block comment")]
        public void Should_Report_Invalid_Text_At_Its_Source(string source, string reason)
        {
            var error = Assert.Throws<TonParseException>(() => _parser.Parse(source));
            error.Message.Should().Contain(reason);
            error.Line.Should().Be(2);
        }

        // @TestID: EDG-ERROR-013
        // @TestID: EDG-ERROR-014
        // @TestID: EDG-ERROR-015
        // @TestID: EDG-EDGE-002
        // @TestID: EDG-EDGE-003
        [Theory]
        [InlineData("1e+", "Invalid number")]
        [InlineData("123abc", "Invalid number")]
        [InlineData("0xGHIJ", "Invalid hex")]
        [InlineData("0b123", "Invalid binary")]
        [InlineData("0b", "Invalid binary")]
        [InlineData("9223372036854775808", "overflow")]
        [InlineData("1.0e999999", "overflow")]
        public void Should_Report_Malformed_Or_Overflowing_Numbers(string literal, string reason)
        {
            var error = Assert.Throws<TonParseException>(() => _parser.Parse($"{{ value = {literal} }}"));
            error.Message.Should().Contain(reason);
            error.Column.Should().Be(11);
        }

        // @TestID: PRS-BASIC-009
        // @TestID: PRS-BASIC-010
        // @TestID: PRS-BASIC-013
        [Fact]
        public void Should_Parse_Numbers_Consistently_Across_Cultures()
        {
            var original = CultureInfo.CurrentCulture;
            try
            {
                CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("de-DE");
                var doc = _parser.Parse("{ hex = 0xDEAD, binary = -0b11, decimal = 1.25, sci = 1.5e-2 }");
                doc.GetValue("/hex").Should().Be(0xDEADL);
                doc.GetValue("/binary").Should().Be(-3L);
                doc.GetValue("/decimal").Should().Be(1.25);
                doc.GetValue("/sci").Should().Be(0.015);
            }
            finally
            {
                CultureInfo.CurrentCulture = original;
            }
        }

        // @TestID: EDG-EDGE-017
        [Fact]
        public void Should_Limit_Mixed_Array_And_Object_Depth()
        {
            var options = new TonParseOptions { MaxNestingDepth = 3 };
            _parser.Parse("{a = [[], [], {}]}", options).RootObject["a"]!.GetArrayCount().Should().Be(3);
            Assert.Throws<TonParseException>(() => _parser.Parse("{a = [[[]]]}", options));
            Assert.Throws<TonParseException>(() => _parser.Parse("{a = [{b = []}]}", options));
        }
    }
}
