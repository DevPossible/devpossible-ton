using System.Diagnostics;
using System.Text;
using FluentAssertions;
using Xunit;

namespace DevPossible.Ton.Tests.Integration
{
    public class LegacyScenariosTests
    {
        private readonly TonParser _parser = new();
        private readonly TonSerializer _serializer = new();

        // @TestID: EDG-ERROR-003 F-002-06
        // @TestID: EDG-ERROR-004 F-002-07
        [Theory]
        [InlineData("{ items = [1, 2, 3} ]")]
        [InlineData("{ items = [1, 2, 3 }")]
        public void Mismatched_Brackets_Report_Expected_Array_End(string source)
        {
            var error = Assert.Throws<TonParseException>(() => _parser.Parse(source));
            error.Message.Should().Contain("']'");
            error.Token!.Value.Should().Be("}");
        }

        // @TestID: EDG-ERROR-005 F-002-08
        // @TestID: EDG-ERROR-024 F-002-35
        [Theory]
        [InlineData("{ items = [1, 2, 3]] }", "]")]
        [InlineData("{ , name = 'test' }", ",")]
        public void Unexpected_Delimiter_Is_Reported_At_The_Offending_Token(string source, string delimiter)
        {
            var error = Assert.Throws<TonParseException>(() => _parser.Parse(source));
            error.Message.Should().Contain("Unexpected token");
            error.Token!.Value.Should().Be(delimiter);
        }

        // @TestID: EDG-EDGE-007 F-002-33
        [Fact]
        public void Trailing_Object_Comma_Does_Not_Add_A_Field()
        {
            var doc = _parser.Parse("{ name = 'test', }");
            doc.RootObject.Properties.Should().ContainSingle();
            doc.GetValue("/name").Should().Be("test");
        }

        // @TestID: EDG-EDGE-011 F-002-39
        [Fact]
        public void Emoji_Identifier_Can_Be_Quoted()
        {
            var error = Assert.Throws<TonParseException>(() => _parser.Parse("{ 🔥hot = true }"));
            error.Message.Should().Contain("Unexpected token");
            error.Column.Should().Be(3);
            _parser.Parse("{ '🔥hot' = true }").GetValue("/🔥hot").Should().Be(true);
        }

        // @TestID: EDG-EDGE-012 F-002-40
        // @TestID: EDG-EDGE-013 F-002-41
        // @TestID: EDG-EDGE-025 F-002-63
        // @TestID: EDG-EDGE-026 F-002-64
        [Theory]
        [InlineData("a\u200Db", "👩‍💻")]
        [InlineData("עברית", "שלום world")]
        [InlineData("العربية", "مرحبا world")]
        [InlineData("text", "has\0null")]
        [InlineData("controls", "\t\u0001\b\f")]
        public void Quoted_Keys_And_Values_Round_Trip_Without_Losing_Characters(string key, string value)
        {
            var doc = _parser.Parse($"{{ '{key}' = '{value}' }}");
            doc.RootObject.Properties[key].Value.Should().Be(value);
            var back = _parser.Parse(_serializer.Serialize(doc));
            back.RootObject.Properties[key].Value.Should().Be(value);
        }

        // @TestID: EDG-EDGE-018 F-002-46
        [Fact]
        public void Recursive_Class_Schema_Applies_At_Each_Level()
        {
            var doc = _parser.Parse("{(node) id=1 child={(node) id=2 child={(node)}}} #! {(node) /id=int(required)}");
            doc.Validate().Errors.Should().ContainSingle(e => e.Path == "/child/child/id");
        }

        // @TestID: EDG-EDGE-019 F-002-47
        [Fact]
        public void Million_Element_Array_Preserves_The_Last_Item()
        {
            var doc = _parser.Parse("{ items = [" + string.Concat(Enumerable.Repeat("0,", 999_999)) + "7] }");
            var items = doc.RootObject["items"]!;
            items.GetArrayCount().Should().Be(1_000_000);
            items.GetArrayElement(999_999)!.Value.Should().Be(7L);
        }

        // @TestID: EDG-EDGE-020 F-002-48
        [Fact]
        public void Mixed_Line_Endings_Separate_Line_Comments_Consistently()
        {
            var doc = _parser.Parse("{// first\r\na=1 // second\rb=2 // third\nc=3}");
            doc.RootObject.Properties.Keys.Should().BeEquivalentTo("a", "b", "c");
            _serializer.Serialize(doc).Replace("\r\n", "\n").Should().NotContain("\r");
        }

        // @TestID: EDG-ERROR-026 F-002-50
        // @TestID: EDG-EDGE-022 F-002-51
        [Fact]
        public void File_Reader_Detects_Boms_And_Replaces_Invalid_Utf8()
        {
            var path = Path.GetTempFileName();
            try
            {
                foreach (var encoding in new[] { Encoding.Unicode, Encoding.UTF32 })
                {
                    File.WriteAllText(path, "{ text='café' }", encoding);
                    _parser.ParseFile(path).GetValue("/text").Should().Be("café");
                }

                File.WriteAllBytes(path, "{text='"u8.ToArray().Append((byte)0xff).Concat("'}"u8.ToArray()).ToArray());
                _parser.ParseFile(path).GetValue("/text").Should().Be("\uFFFD");
            }
            finally
            {
                File.Delete(path);
            }
        }

        // @TestID: EDG-ERROR-031 F-002-57
        [Fact]
        public void Exclusive_File_Lock_Is_Reported_And_Releasing_It_Allows_Retry()
        {
            var path = Path.GetTempFileName();
            try
            {
                File.WriteAllText(path, "{id=1}");
                using (File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                    Assert.ThrowsAny<IOException>(() => _parser.ParseFile(path));
                _parser.ParseFile(path).GetValue("/id").Should().Be(1L);
            }
            finally
            {
                File.Delete(path);
            }
        }

        // @TestID: EDG-EDGE-028 F-002-66
        [Fact]
        public void Long_Pi_Literal_Rounds_To_The_Nearest_Double()
        {
            _parser.Parse("{pi=3.14159265358979323846264338327950288}").GetValue("/pi").Should().Be(Math.PI);
        }

        // @TestID: NUM-EDGE-002 F-007-08
        // @TestID: NUM-EDGE-004 F-007-10
        [Theory]
        [InlineData("-1")]
        [InlineData("-999")]
        [InlineData("0xFF")]
        [InlineData("0b1010")]
        public void Special_Numeric_Names_Stay_Quoted(string key)
        {
            var doc = _parser.Parse($"{{ '{key}' = 'value' }}");
            var text = _serializer.Serialize(doc);
            text.Should().Contain($"'{key}' = ");
            _parser.Parse(text).RootObject.Properties[key].Value.Should().Be("value");
        }

        // @TestID: NUM-EDGE-003 F-007-09
        // @TestID: NUM-BASIC-008 F-007-17
        [Theory]
        [InlineData("999999999999")]
        [InlineData("123abc")]
        [InlineData("abc123")]
        [InlineData("a1b2c3")]
        public void Numeric_And_Alphanumeric_Keys_Are_Not_Converted_To_Numbers(string key)
        {
            var doc = _parser.Parse($"{{ {key} = 'value' }}");
            doc.RootObject.Properties[key].Value.Should().Be("value");
        }

        // @TestID: NUM-EDGE-005 F-007-16
        // @TestID: NUM-EDGE-006 F-007-18
        [Theory]
        [InlineData("१२३")]
        [InlineData("一二三")]
        [InlineData(".")]
        [InlineData(".123")]
        [InlineData("123.")]
        [InlineData("1.2.3")]
        public void Quoted_Numeric_Keys_Are_Preserved_Literally(string key)
        {
            var doc = _parser.Parse($"{{ '{key}' = 'value' }}");
            doc.RootObject.Properties[key].Value.Should().Be("value");
        }

        // @TestID: NUM-VALID-001 F-007-12
        [Fact]
        public void Numeric_Schema_Paths_Validate_Required_And_MaxLength()
        {
            const string schema = "#! {(report) /2024=int(required), /123=string(maxLength(10))}";
            _parser.Parse("{(report) 2024=42 123='ok'} " + schema).Validate().IsValid.Should().BeTrue();
            _parser.Parse("{(report) 123='01234567890'} " + schema).Validate().Errors
                .Select(e => e.Path).Should().BeEquivalentTo("/2024", "/123");
        }

        // @TestID: VAL-PERF-001 F-011-24
        [Fact]
        public void Hundred_Rules_Validate_A_Thousand_Properties_In_Under_100_Milliseconds()
        {
            var properties = string.Join(",", Enumerable.Range(0, 1000).Select(i => $"p{i}={i}"));
            var rules = string.Join(",", Enumerable.Range(0, 100).Select(i => $"/p{i}=int(required)"));
            var doc = _parser.Parse($"{{(row) {properties}}} #! {{(row) {rules}}}");
            doc.Validate().IsValid.Should().BeTrue();
            var clock = Stopwatch.StartNew();
            var result = doc.Validate();
            clock.Stop();
            result.IsValid.Should().BeTrue();
            clock.Elapsed.Should().BeLessThan(TimeSpan.FromMilliseconds(100));
        }
    }
}
