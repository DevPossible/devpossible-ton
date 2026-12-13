# Generated from the knowledge base page https://devpossible.atlassian.net/wiki/spaces/TF/pages/65175657 (version 1). Do not edit: change the page, then pull it.
# Checksum: sha256:367d31233ad48f1ed1982669ec2284fa595d01147dda3c90b1b59a6889bc3eda
@F-012
Feature: TON cross-language conformance
  Library consumers can exchange TON documents without losing values, comments or validation rules.

  # @TestID: PRS-SYNTAX-101
  @TON-3 @TON-4 @PRS-SYNTAX-101 @F-012-01
  Scenario: Exchange assignments and JSON objects
    Given { id = "tie" } and { "id": "tie" }
    When each input is parsed and serialized as TON
    Then both outputs use equals assignments and reparse with id equal to "tie"

  # @TestID: PRS-DUP-101
  @TON-3 @TON-4 @PRS-DUP-101 @F-012-02
  Scenario: Detect duplicate keys within each object
    Given repeated keys including nested and quoted keys
    When strict duplicate checking is enabled
    Then parsing fails with a duplicate key error
    And the same key in separate objects remains valid

  # @TestID: SER-COMMENT-101
  @TON-3 @TON-4 @SER-COMMENT-101 @F-012-03
  Scenario: Retain rationale through document edits
    Given a document with line and block comments and a quoted URL
    When a field is edited and the document is serialized
    Then the original comments are retained in order without duplication
    And the URL remains a string
    And the edited value survives reparsing

  # @TestID: VAL-SCHEMA-101
  @TON-3 @TON-4 @VAL-SCHEMA-101 @F-012-04
  Scenario: Honor embedded schema constraints
    Given {(ldl) id = 1} followed by #! {(ldl) /id = string(required) }
    When the schema is written on one or several lines
    Then the document parses and validation rejects the numeric id
    And validation accepts a string id

  # @TestID: INT-PACKAGE-101
  @TON-3 @TON-4 @INT-PACKAGE-101 @F-012-05
  Scenario: Use the installed library through its public entry point
    Given a locally packaged library or versioned module
    When a fresh consumer imports it and parses an assignment
    Then the consumer reads the assigned value without internal paths
    And the JavaScript package supports both ESM and CommonJS

  # @TestID: PRS-ERROR-101
  @TON-3 @TON-4 @PRS-ERROR-101 @F-012-06
  Scenario: Reject malformed schemas and trailing content
    When parsing an invalid rule, a malformed enumeration or unrelated tokens after an object
    Then parsing terminates with an error and never silently ignores the remaining input

  # @TestID: PRS-KEY-101
  @TON-3 @TON-4 @PRS-KEY-101 @F-012-07
  Scenario: Treat quoted keys as data
    Given keys "__proto__", "id:name" and "001"
    When the document is serialized and parsed
    Then all three keys and values survive exactly
    And only fields present on the object satisfy required properties
