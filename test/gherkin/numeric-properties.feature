# Generated from the knowledge base page https://devpossible.atlassian.net/wiki/spaces/TF/pages/65863734 (version 1). Do not edit: change the page, then pull it.
# Checksum: sha256:fb870607e4628dd53775a7e5293583e53f0003adb3735bc87eb9e2dd403fd32b
@F-007
Feature: TON Numeric Property Names
  As a TON parser
  I need to handle numeric and alphanumeric property names
  So that users can use numbers as property keys

  Background:
    Given a TON parser supporting numeric properties

  # @TestID: NUM-BASIC-001
  @TON-2 @NUM-BASIC-001 @F-007-01
  Scenario: Pure numeric property names
    When I parse:
      ```
      {
        123 = 'value1',
        456 = 'value2',
        789 = 'value3'
      }
      ```
    Then property "123" should equal "value1"
    And property "456" should equal "value2"
    And property "789" should equal "value3"

  # @TestID: NUM-BASIC-002
  @TON-2 @NUM-BASIC-002 @F-007-02
  Scenario: Properties starting with numbers
    When I parse:
      ```
      {
        1property = 'first',
        2ndProperty = 'second',
        3rdItem = 'third'
      }
      ```
    Then all properties should be parsed correctly

  # @TestID: NUM-BASIC-003
  @TON-2 @NUM-BASIC-003 @F-007-03
  Scenario: Year-based properties
    When I parse:
      ```
      {
        revenues = {
          2022 = 450000000,
          2023 = 520000000,
          2024 = 380000000
        }
      }
      ```
    Then year properties should work as expected

  # @TestID: NUM-BASIC-004
  @TON-2 @NUM-BASIC-004 @F-007-04
  Scenario: Mixed numeric and regular properties
    When I parse:
      ```
      {
        name = 'John',
        123 = 'numeric',
        age = 30,
        2024 = 'year',
        active = true
      }
      ```
    Then both types should coexist

  # @TestID: NUM-EDGE-001
  @TON-2 @NUM-EDGE-001 @F-007-05
  Scenario: Zero and leading zeros
    When I parse:
      ```
      {
        0 = 'zero',
        00 = 'double zero',
        01 = 'zero one',
        001 = 'triple zero one'
      }
      ```
    Then each should be distinct property

  # @TestID: NUM-BASIC-005
  @TON-2 @NUM-BASIC-005 @F-007-06
  Scenario: Floating point property names
    When I parse:
      ```
      {
        3.14 = 'pi',
        2.718 = 'e',
        1.0 = 'one point zero'
      }
      ```
    Then decimal points should be allowed

  # @TestID: NUM-BASIC-006
  @TON-2 @NUM-BASIC-006 @F-007-07
  Scenario: Scientific notation names
    When I parse:
      ```
      {
        1e3 = 'thousand',
        1e6 = 'million',
        1.5e2 = 'one fifty'
      }
      ```
    Then scientific notation should work

  # @TestID: NUM-EDGE-002
  @TON-2 @NUM-EDGE-002 @F-007-08
  Scenario: Negative number names
    When I parse:
      ```
      {
        "-1" = 'negative one',
        "-999" = 'negative many'
      }
      ```
    Then negative numbers need quotes

  # @TestID: NUM-EDGE-003
  @TON-2 @NUM-EDGE-003 @F-007-09
  Scenario: Very large number names
    When I parse:
      ```
      {
        999999999999 = 'very large'
      }
      ```
    Then large numbers should work

  # @TestID: NUM-EDGE-004
  @TON-2 @NUM-EDGE-004 @F-007-10
  Scenario: Hex and binary as names
    When I parse:
      ```
      {
        "0xFF" = 'hex name',
        "0b1010" = 'binary name'
      }
      ```
    Then special formats need quotes

  # @TestID: NUM-FORMAT-001
  @TON-2 @NUM-FORMAT-001 @F-007-11
  Scenario: Serializing numeric properties
    Given an object with numeric property names
    When I serialize to TON
    Then numeric names should not have quotes
    And format should be valid

  # @TestID: NUM-VALID-001
  @TON-2 @NUM-VALID-001 @F-007-12
  Scenario: Validating numeric properties
    Given a schema with numeric property paths:
      ```
      #! {
        /2024 = int(required),
        /123 = string(maxLength(10))
      }
      ```
    When I validate matching document
    Then validation should work correctly

  # @TestID: NUM-BASIC-007
  @TON-2 @NUM-BASIC-007 @F-007-13
  Scenario: Accessing numeric properties
    Given a parsed object with numeric properties
    When I access property "123"
    Then I should get the correct value
    When I access property 123 as number
    Then it should be converted to string key

  # @TestID: NUM-NESTED-001
  @TON-2 @NUM-NESTED-001 @F-007-14
  Scenario: Numeric properties in arrays
    When I parse:
      ```
      {
        items = [
          { 1 = 'first', 2 = 'second' },
          { 100 = 'hundred', 200 = 'two hundred' }
        ]
      }
      ```
    Then numeric properties in array objects should work

  # @TestID: NUM-FORMAT-002
  @TON-2 @NUM-FORMAT-002 @F-007-15
  Scenario: Property ordering with numbers
    When I parse and serialize:
      ```
      {
        z = 'last',
        123 = 'numeric',
        a = 'first',
        456 = 'another'
      }
      ```
    Then property order should be maintained or follow consistent ordering rules

  # @TestID: NUM-EDGE-005
  @TON-2 @NUM-EDGE-005 @F-007-16
  Scenario: Unicode digits
    When I parse:
      ```
      {
        "१२३" = 'Hindi numbers',
        "一二三" = 'Chinese numbers'
      }
      ```
    Then unicode digits should be handled

  # @TestID: NUM-BASIC-008
  @TON-2 @NUM-BASIC-008 @F-007-17
  Scenario: Mixed alphanumeric
    When I parse:
      ```
      {
        123abc = 'starts with number',
        abc123 = 'ends with number',
        a1b2c3 = 'mixed'
      }
      ```
    Then all should parse correctly

  # @TestID: NUM-EDGE-006
  @TON-2 @NUM-EDGE-006 @F-007-18
  Scenario: Edge cases
    When I parse:
      ```
      {
        "." = 'just dot',
        ".123" = 'starts with dot',
        "123." = 'ends with dot',
        "1.2.3" = 'multiple dots'
      }
      ```
    Then special cases should be handled
