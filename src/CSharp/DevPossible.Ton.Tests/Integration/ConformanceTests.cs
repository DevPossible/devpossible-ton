using FluentAssertions;
using Xunit;

namespace DevPossible.Ton.Tests.Integration
{
    public class ConformanceTests
    {
        private readonly TonParser _parser = new TonParser();
        private readonly TonSerializer _serializer = new TonSerializer();

        // @TestID: PRS-SYNTAX-101 (F-012-01)
        [Theory]
        [InlineData("{ id = 'tie' }")]
        [InlineData("// rationale\n{\"id\":\"tie\"}")]
        public void Should_Write_Canonical_Assignments(string source)
        {
            var text = _serializer.Serialize(_parser.Parse(source));
            text.Should().Contain("id = 'tie'");
            _parser.Parse(text).GetValue("/id").Should().Be("tie");
        }

        // @TestID: PRS-DUP-101 (F-012-02)
        // @TestID: EDG-ERROR-008
        [Theory]
        [InlineData("{ id = 1,\n id = 2 }")]
        [InlineData("{ items = [{ id = 1,\n 'id' = 2 }] }")]
        [InlineData("{\"item\":{\"id\":null,\n \"id\":true}}")]
        public void Strict_Mode_Should_Reject_Duplicates_At_Second_Key(string source)
        {
            var error = Assert.Throws<TonParseException>(() => _parser.Parse(source, TonParseOptions.Strict));
            error.Message.Should().Contain("Duplicate property 'id'");
            error.Line.Should().Be(2);
            error.Column.Should().Be(2);
        }

        // @TestID: PRS-DUP-101 (F-012-02)
        [Fact]
        public void Case_Distinct_Properties_Should_Survive_Strict_And_Default_Parsing()
        {
            const string source = "{ id = 'a', ID = 'b', @id = 'c' }";
            var strict = _parser.Parse(source, TonParseOptions.Strict);
            var doc = _parser.Parse(_serializer.Serialize(strict));
            doc.RootObject.Properties.Keys.Should().BeEquivalentTo("id", "ID", "@id");
            doc.RootObject["id"]!.ToString().Should().Be("a");
            doc.RootObject["ID"]!.ToString().Should().Be("b");
            doc.RootObject["@id"]!.ToString().Should().Be("c");
        }

        // @TestID: EDG-EDGE-001
        [Fact]
        public void Should_Scope_Key_Checks_To_One_Object()
        {
            var source = "{ a = { id = 1 }, b = { id = 2 } }";
            var root = _parser.Parse(source, TonParseOptions.Strict).RootObject;
            root.Properties.Should().HaveCount(2);
            _parser.Parse("{ id = 1, 'id' = 2 }").GetValue("/id").Should().Be(2L);
        }

        // @TestID: SER-COMMENT-101 (F-012-03)
        // @TestID: SER-COMPLEX-007
        [Fact]
        public void Should_Keep_Comments_And_Edits_In_Document_Roundtrip()
        {
            const string source = "// rationale\r\n{ url = 'https://example.org/*text*/', /* block\ncomment */ id = 1 } // end";
            var doc = _parser.Parse(source);
            doc.Comments.Should().Equal("// rationale", "/* block\ncomment */", "// end");
            _serializer.Serialize(doc, new TonSerializeOptions { PreserveComments = false }).Should().NotContain("// rationale");
            doc.SetValue("/id", 2);
            var text = _serializer.Serialize(doc);
            text.Should().StartWith("// rationale");
            text.Should().Contain("/* block\ncomment */").And.Contain("// end");
            text.Should().Contain("/*text*/", Exactly.Once());
            _parser.Parse(text).GetValue("/id").Should().Be(2L);
            _serializer.Serialize(_parser.Parse(text)).Should().Be(text);
            TonFormatter.FormatString(source).Should().Contain("// rationale");
            _serializer.Serialize(_parser.Parse(source, new TonParseOptions { PreserveComments = false }))
                .Should().NotContain("// rationale");
        }

        // @TestID: VAL-SCHEMA-101 (F-012-04)
        [Theory]
        [InlineData("#! {(ldl) /id = string(required) }")]
        [InlineData("#! {(ldl)\n /id = string(required)\n}")]
        public void Should_Validate_Embedded_Schemas_And_Preserve_Them_When_Formatting(string schema)
        {
            var source = "{(ldl) id = 1}\n" + schema;
            var result = _parser.Parse(source).Validate();
            result.IsValid.Should().BeFalse();
            result.Errors.Should().ContainSingle(e => e.Path == "/id" && e.Message.Contains("Type mismatch"));
            _parser.Parse("{(ldl)}\n" + schema).Validate().IsValid.Should().BeFalse();
            _parser.Parse("{(ldl) id = 'tie'}\n" + schema).Validate().IsValid.Should().BeTrue();
            _parser.Parse(TonFormatter.FormatString(source)).Validate().IsValid.Should().BeFalse();
            var roundtrip = _serializer.Serialize(_parser.Parse(source));
            _parser.Parse(roundtrip).Validate().IsValid.Should().BeFalse();
            _serializer.Serialize(_parser.Parse(source), new TonSerializeOptions { IncludeSchema = false })
                .Should().NotContain("#!");
        }

        // @TestID: PRS-ERROR-101 (F-012-06)
        [Theory]
        [InlineData("{} unexpected")]
        [InlineData("{} {}")]
        [InlineData("{} #!")]
        [InlineData("{} #! {(ldl) id = string(required)}")]
        [InlineData("{} #! {(ldl) /id = string(1)}")]
        [InlineData("{} #! enum(State) [1]")]
        public void Should_Reject_Trailing_Content_And_Malformed_Schemas(string source)
        {
            Assert.Throws<TonParseException>(() => _parser.Parse(source));
        }

        // @TestID: PRS-KEY-101 (F-012-07)
        [Theory]
        [InlineData("__proto__")]
        [InlineData("é")]
        [InlineData("a-b")]
        [InlineData("id:name")]
        [InlineData("001")]
        [InlineData("null")]
        [InlineData("true")]
        [InlineData("enum")]
        [InlineData("-name")]
        [InlineData("@")]
        public void Should_Roundtrip_Literal_Property_Names(string key)
        {
            var source = $"{{ \"{key}\": \"tie\" }}";
            var serialized = _serializer.Serialize(_parser.Parse(source));
            if (key == "é") serialized.Should().Contain("'\\u00e9'");
            if (key == "a-b") serialized.Should().Contain("'a-b'");
            var doc = _parser.Parse(serialized);
            doc.RootObject.Properties.Keys.Should().Equal(key);
            doc.RootObject[key]!.ToString().Should().Be("tie");
        }
    }
}
