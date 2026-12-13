# Generated from the knowledge base page https://devpossible.atlassian.net/wiki/spaces/TF/pages/65896522 (version 1). Do not edit: change the page, then pull it.
# Checksum: sha256:9c3121e62217bcbd13b84559cbbbfe80fbf5952ee027e648f6041e8700163395
@F-006
Feature: TON Multi-line String Support
  As a TON parser
  I need to handle multi-line strings with triple quotes
  So that users can include formatted text and code

  Background:
    Given a TON parser with multi-line string support

  # @TestID: MLS-BASIC-001
  @TON-2 @MLS-BASIC-001 @F-006-01
  Scenario: Basic triple-quoted string
    When I parse:
      ```
      {
        text = """Hello World"""
      }
      ```
    Then property "text" should equal "Hello World"

  # @TestID: MLS-BASIC-002
  @TON-2 @MLS-BASIC-002 @F-006-02
  Scenario: Multi-line with line breaks
    When I parse:
      ```
      {
        text = """
        Line 1
        Line 2
        Line 3
        """
      }
      ```
    Then property "text" should equal "Line 1\nLine 2\nLine 3"

  # @TestID: MLS-COMPLEX-001
  @TON-2 @MLS-COMPLEX-001 @F-006-03
  Scenario: Indentation handling
    When I parse:
      ```
      {
        code = """
            function greet(name) {
                console.log(`Hello, ${name}!`);
                return true;
            }
        """
      }
      ```
    Then common indentation should be removed
    And relative indentation should be preserved
    And the result should be:
      ```
      function greet(name) {
          console.log(`Hello, ${name}!`);
          return true;
      }
      ```

  # @TestID: MLS-COMPLEX-002
  @TON-2 @MLS-COMPLEX-002 @F-006-04
  Scenario: Mixed indentation levels
    When I parse:
      ```
      {
        doc = """
        Title
            Indented section
                More indented
            Back to first indent
        No indent
        """
      }
      ```
    Then indentation structure should be preserved

  # @TestID: MLS-BASIC-003
  @TON-2 @MLS-BASIC-003 @F-006-05
  Scenario: Empty lines preservation
    When I parse:
      ```
      {
        text = """
        First paragraph

        Second paragraph

        Third paragraph
        """
      }
      ```
    Then empty lines should be preserved

  # @TestID: MLS-BASIC-004
  @TON-2 @MLS-BASIC-004 @F-006-06
  Scenario: Triple single quotes
    When I parse:
      ```
      {
        text = '''
        Using single quotes
        '''
      }
      ```
    Then it should work same as double quotes

  # @TestID: MLS-COMPLEX-003
  @TON-2 @MLS-COMPLEX-003 @F-006-07
  Scenario: Escape sequences in multi-line
    When I parse:
      ```
      {
        text = """
        Line with \t tab
        Line with \" quotes
        Line with \\ backslash
        Unicode: \u0041\u0042\u0043
        """
      }
      ```
    Then escape sequences should be processed

  # @TestID: MLS-BASIC-005
  @TON-2 @MLS-BASIC-005 @F-006-08
  Scenario: Inline multi-line string
    When I parse:
      ```
      { text = """All on one line""" }
      ```
    Then property "text" should equal "All on one line"

  # @TestID: MLS-EDGE-001
  @TON-2 @MLS-EDGE-001 @F-006-09
  Scenario: Content starting on opening line
    When I parse:
      ```
      {
        text = """First line
        Second line
        """
      }
      ```
    Then first line should be included

  # @TestID: MLS-EDGE-002
  @TON-2 @MLS-EDGE-002 @F-006-10
  Scenario: Tab indentation
    When I parse string with tab indentation:
      ```
      {
        text = """
        \tTabbed line 1
        \tTabbed line 2
        \t\tDouble tabbed
        """
      }
      ```
    Then tabs should be handled correctly

  # @TestID: MLS-EDGE-003
  @TON-2 @MLS-EDGE-003 @F-006-11
  Scenario: Mixed tabs and spaces
    When I parse mixed indentation
    Then parser should handle it or report warning about mixed indentation

  # @TestID: MLS-EDGE-004
  @TON-2 @MLS-EDGE-004 @F-006-12
  Scenario: Trailing whitespace
    When I parse:
      ```
      {
        text = """
        Line with trailing spaces
        Line without
        """
      }
      ```
    Then trailing spaces should be preserved

  # @TestID: MLS-BASIC-006
  @TON-2 @MLS-BASIC-006 @F-006-13
  Scenario: Special characters in multi-line
    When I parse:
      ```
      {
        text = """
        Special: !@#$%^&*()
        Quotes: 'single' and "double"
        Math: 1 + 2 = 3
        """
      }
      ```
    Then all characters should be preserved

  # @TestID: MLS-PERF-001
  @TON-2 @MLS-PERF-001 @F-006-14
  Scenario: Very long multi-line strings
    Given a multi-line string with 10000 lines
    When I parse the document
    Then all lines should be preserved
    And performance should be acceptable

  # @TestID: MLS-BASIC-007
  @TON-2 @MLS-BASIC-007 @F-006-15
  Scenario: Nested quote marks
    When I parse:
      ```
      {
        text = """
        He said "Hello" and she replied 'Hi'
        """
      }
      ```
    Then quotes should not need escaping

  # @TestID: MLS-EDGE-005
  @TON-2 @MLS-EDGE-005 @F-006-16
  Scenario: Windows line endings
    When I parse multi-line with \r\n endings
    Then line endings should be normalized to \n

  # @TestID: MLS-EDGE-006
  @TON-2 @MLS-EDGE-006 @F-006-17
  Scenario: Mac line endings
    When I parse multi-line with \r endings
    Then line endings should be normalized to \n

  # @TestID: MLS-EDGE-007
  @TON-2 @MLS-EDGE-007 @F-006-18
  Scenario: Empty multi-line string
    When I parse:
      ```
      {
        text = """"""
      }
      ```
    Then property "text" should be empty string

  # @TestID: MLS-EDGE-008
  @TON-2 @MLS-EDGE-008 @F-006-19
  Scenario: Only whitespace multi-line
    When I parse:
      ```
      {
        text = """


        """
      }
      ```
    Then property "text" should contain only newlines

  # @TestID: MLS-FORMAT-001
  @TON-2 @MLS-FORMAT-001 @F-006-20
  Scenario: Serializing multi-line strings
    Given an object with multi-line string property
    When I serialize with pretty format
    Then multi-line strings should use triple quotes
    And indentation should be appropriate

  # @TestID: MLS-VALID-001
  @TON-2 @MLS-VALID-001 @F-006-21
  Scenario: Round-trip multi-line strings
    Given a document with complex multi-line strings
    When I parse, serialize, and parse again
    Then multi-line content should be preserved exactly
