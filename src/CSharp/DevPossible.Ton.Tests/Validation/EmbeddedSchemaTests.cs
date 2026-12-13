using FluentAssertions;
using Xunit;

namespace DevPossible.Ton.Tests.Validation
{
    public class EmbeddedSchemaTests
    {
        private readonly TonParser _parser = new TonParser();

        // @TestID: VAL-COMPLEX-005 F-011-21
        [Theory]
        [InlineData("{primary={port=8080},backup={port=8081}}", null)]
        [InlineData("{primary={port=8080},backup={port=0}}", "/servers/backup/port")]
        [InlineData("[{port=65535},{port=65536}]", "/servers/1/port")]
        [InlineData("[{port=1},{}]", "/servers/1/port")]
        public void Wildcard_Paths_Check_Each_Server(string servers, string? errorPath)
        {
            var text = "{(config) servers=" + servers + "}\n#! {(config) /* check ports */ " +
                "/servers/*/port=int(required,range(1,65535)) }";
            var doc = _parser.Parse(TonFormatter.FormatString(text));
            var result = doc.Validate();
            if (errorPath == null)
                result.IsValid.Should().BeTrue();
            else
                result.Errors.Should().ContainSingle(e => e.Path == errorPath);
        }

        // @TestID: VAL-COMPLEX-005 F-011-21
        [Fact]
        public void Wildcard_Can_End_A_Schema_Path()
        {
            const string text = "/*/comment */ {(test) scores=[0,1,2]} #! {(test) /scores/* = int(min(1)) }";
            _parser.Parse(text).Validate().Errors.Should().ContainSingle(e => e.Path == "/scores/0");
        }

        // @TestID: VAL-FORMAT-001
        // @TestID: VAL-FORMAT-002
        // @TestID: VAL-FORMAT-003
        // @TestID: VAL-FORMAT-004
        [Theory]
        [InlineData("string(format(email))", "user@example.com", "invalid-email", "Invalid email format")]
        [InlineData("string(format(url))", "https://example.com", "not-a-url", "Invalid URL format")]
        [InlineData("date", "2024-01-15T10:30:00Z", "not-a-date", "Invalid date format")]
        [InlineData("guid", "550e8400-e29b-41d4-a716-446655440000", "not-a-guid", "Invalid GUID format")]
        public void Should_Validate_Formats_After_Formatting(string type, string valid, string invalid, string reason)
        {
            var text = $"{{(test) field = '{valid}' }} #! {{(test) /field = {type} }}";
            var doc = _parser.Parse(TonFormatter.FormatString(text));
            doc.Validate().IsValid.Should().BeTrue();
            doc.SetValue("/field", invalid);
            var result = doc.Validate();
            result.IsValid.Should().BeFalse();
            result.Errors.Should().ContainSingle(e => e.Path == "/field" && e.Message == reason);
        }

        // @TestID: VAL-FORMAT-005
        [Fact]
        public void Should_Return_Validation_Error_For_Malformed_Pattern()
        {
            var doc = _parser.Parse("{(test) value = 'abc'} #! {(test) /value = string(pattern('['))}");
            var result = doc.Validate();
            result.IsValid.Should().BeFalse();
            result.Errors.Should().ContainSingle(e => e.Path == "/value" && e.Message.Contains("pattern"));
        }

        // @TestID: VAL-BASIC-004
        // @TestID: VAL-BASIC-008
        // @TestID: VAL-ERROR-001
        [Fact]
        public void Should_Apply_Constraints_To_Array_Elements_And_Nested_Arrays()
        {
            const string source = "{(test) scores = [0, 5, 11], matrix = [[1], [false]], names = ['ok', 'x'] }" +
                " #! {(test) /scores = array:int(range(0,10)), /matrix = array:array:int, /names = array:string(minLength(2)) }";
            var result = _parser.Parse(source).Validate();
            result.Errors.Select(e => e.Path).Should().BeEquivalentTo("/scores/2", "/matrix", "/names/1");
        }

        // @TestID: VAL-COMPLEX-003
        [Fact]
        public void Should_Validate_Classed_Objects_Inside_Properties_And_Arrays()
        {
            const string source = "{ item = {(row)}, items = [{(row) id = 1}, {(row) id = 'ok'}] } #! {(row) /id = string(required)}";
            var result = _parser.Parse(source).Validate();
            result.Errors.Select(e => e.Path).Should().BeEquivalentTo("/item/id", "/items/0/id");
        }

        // @TestID: VAL-COMPLEX-002
        [Fact]
        public void Should_Apply_Declared_Defaults_Without_Overwriting_Existing_Values()
        {
            const string source = "{(test) enabled = false} #! {(test) /status = string(default(active)), " +
                "/count = int(default(0)), /enabled = boolean(default(true)), /tags = array:string(default(['a', 'b'])) }";
            var doc = _parser.Parse(source);
            doc.Validate().IsValid.Should().BeTrue();
            doc.GetValue("/status").Should().Be("active");
            doc.GetValue("/count").Should().Be(0L);
            doc.GetValue("/enabled").Should().Be(false);
            doc.RootObject["tags"]!.GetArrayElement(1)!.ToString().Should().Be("b");
            var disabled = _parser.Parse(source, new TonParseOptions { ApplyDefaults = false });
            disabled.Validate().IsValid.Should().BeTrue();
            disabled.GetValue("/status").Should().BeNull();
        }
    }
}
