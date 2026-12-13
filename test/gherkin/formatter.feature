# Generated from the knowledge base page https://devpossible.atlassian.net/wiki/spaces/TF/pages/65896470 (version 1). Do not edit: change the page, then pull it.
# Checksum: sha256:d6a7a77c08c425406a947c3db8fb7483ad1b1dab9e5808ec6687425e69d51ae7
@F-003
Feature: TON Formatter
  As a TON formatter
  I need to format TON documents in different styles
  So that users can maintain consistent code style

  Background:
    Given a TON formatter instance

  # @TestID: FMT-FORMAT-001
  @TON-2 @FMT-FORMAT-001 @F-003-01
  Scenario: Format to pretty style
    Given unformatted TON:
      ```
      {name='Test',version=1.0,active=true,nested={a=1,b=2}}
      ```
    When I format with pretty style
    Then output should be:
      ```
      #@ tonVersion = '1'

      {
          name = $'Test',
          version = %1.0,
          active = true,
          nested = {
              a = %1,
              b = %2
          }
      }
      ```

  # @TestID: FMT-FORMAT-002
  @TON-2 @FMT-FORMAT-002 @F-003-02
  Scenario: Format to compact style
    Given formatted TON:
      ```
      {
          name = 'Test',
          version = 1.0,
          active = true
      }
      ```
    When I format with compact style
    Then output should be:
      ```
      {name = 'Test', version = 1.0, active = true}
      ```

  # @TestID: FMT-FORMAT-003
  @TON-2 @FMT-FORMAT-003 @F-003-03
  Scenario: Preserve comments
    Given TON with comments:
      ```
      // Header comment
      {
          name = 'Test', // Inline comment
          /* Block comment */
          value = 42
      }
      ```
    When I format with comment preservation
    Then comments should be maintained

  # @TestID: FMT-FORMAT-004
  @TON-2 @FMT-FORMAT-004 @F-003-04
  Scenario: Handle type hints
    Given TON with type hints:
      ```
      {name=$'Test',age=%30,active=&true}
      ```
    When I format with pretty style
    Then type hints should be preserved

  # @TestID: FMT-FORMAT-005
  @TON-2 @FMT-FORMAT-005 @F-003-05
  Scenario: Format arrays
    Given TON with arrays:
      ```
      {items=[1,2,3],matrix=[[1,2],[3,4]]}
      ```
    When I format with pretty style
    Then arrays should be formatted:
      ```
      {
          items = [1, 2, 3],
          matrix = [
              [1, 2],
              [3, 4]
          ]
      }
      ```

  # @TestID: FMT-FORMAT-006
  @TON-2 @FMT-FORMAT-006 @F-003-06
  Scenario: Format enums
    Given TON with enums:
      ```
      {status=|active|,perms=|read|write|execute|}
      ```
    When I format with pretty style
    Then enums should be spaced properly

  # @TestID: FMT-FORMAT-007
  @TON-2 @FMT-FORMAT-007 @F-003-07
  Scenario: Format multi-line strings
    Given TON with multi-line strings
    When I format
    Then multi-line strings should maintain formatting
    And indentation should be correct

  # @TestID: FMT-FORMAT-008
  @TON-2 @FMT-FORMAT-008 @F-003-08
  Scenario: Custom indentation
    Given a formatter with 2-space indentation
    When I format a nested structure
    Then indentation should be 2 spaces per level

  # @TestID: FMT-FORMAT-009
  @TON-2 @FMT-FORMAT-009 @F-003-09
  Scenario: Sort properties
    Given formatter with property sorting enabled
    When I format:
      ```
      {z='last',a='first',m='middle'}
      ```
    Then output should be:
      ```
      {
          a = 'first',
          m = 'middle',
          z = 'last'
      }
      ```

  # @TestID: FMT-FORMAT-010
  @TON-2 @FMT-FORMAT-010 @F-003-10
  Scenario: Omit null values
    Given formatter with omitNulls option
    When I format:
      ```
      {name='Test',value=null,active=true}
      ```
    Then output should not contain null property

  # @TestID: FMT-FORMAT-011
  @TON-2 @FMT-FORMAT-011 @F-003-11
  Scenario: Format class names
    Given TON with class names:
      ```
      {(person)name='John',{(address)street='Main'}}
      ```
    When I format with pretty style
    Then class names should be preserved

  # @TestID: FMT-FORMAT-012
  @TON-2 @FMT-FORMAT-012 @F-003-12
  Scenario: Format headers
    Given TON with header:
      ```
      #@tonVersion='1',@schema='test'
      {value=42}
      ```
    When I format
    Then header should be formatted properly

  # @TestID: FMT-FORMAT-013
  @TON-2 @FMT-FORMAT-013 @F-003-13
  Scenario: Format inline schemas
    Given TON with inline schema
    When I format
    Then schema should be formatted
    And maintain readability

  # @TestID: FMT-FORMAT-014
  @TON-2 @FMT-FORMAT-014 @F-003-14
  Scenario: Line length limits
    Given formatter with 80 character line limit
    When I format long lines
    Then lines should be wrapped appropriately or arrays/objects should be multi-line

  # @TestID: FMT-FORMAT-015
  @TON-2 @FMT-FORMAT-015 @F-003-15
  Scenario: Trailing commas
    Given formatter with trailing comma preference
    When I format arrays and objects
    Then trailing commas should be added or removed based on setting

  # @TestID: FMT-FORMAT-016
  @TON-2 @FMT-FORMAT-016 @F-003-16
  Scenario: Quote style
    Given formatter preferring single quotes
    When I format strings
    Then single quotes should be used unless escaping is needed

  # @TestID: FMT-FORMAT-017
  @TON-2 @FMT-FORMAT-017 @F-003-17
  Scenario: Number formatting
    Given various number formats
    When I format
    Then hex should remain hex
    And binary should remain binary
    And scientific notation preserved

  # @TestID: FMT-VALID-001
  @TON-2 @FMT-VALID-001 @F-003-18
  Scenario: Idempotent formatting
    Given a formatted document
    When I format it again
    Then output should be identical
    And no changes should occur

  # @TestID: FMT-ERROR-001
  @TON-2 @FMT-ERROR-001 @F-003-19
  Scenario: Error recovery
    Given malformed TON
    When I attempt to format
    Then formatter should report errors
    And preserve as much as possible

  # @TestID: FMT-BASIC-001
  @TON-2 @FMT-BASIC-001 @F-003-20
  Scenario: Format from file
    Given a TON file "input.ton"
    When I format the file
    Then formatted output should be written
    And original can be backed up

  # @TestID: FMT-BASIC-002
  @TON-2 @FMT-BASIC-002 @F-003-21
  Scenario: Batch formatting
    Given multiple TON files
    When I format all files
    Then each should be formatted
    And consistent style applied
