# Triage rubric

The Triage stage of the OpenCRVS factory reads this file. It sets the fields Severity and Priority of an issue in the GitHub project "OpenCRVS Core". People use the same rules when they triage an issue.

Choose the first rule that matches. Write the reason in one line, and name the rule that you used.

## Severity

Severity is the effect on the users and on the records, when the problem happens. It does not say how often the problem happens. Each heading below is the name of an option of the field `Severity`.

### Critical: wrong or lost record

- A record is wrong, lost or duplicated, or the system saves a declaration with data that the user did not enter.
- A user sees or changes data that their role must not see or change.
- The system shows or prints a certificate with wrong data.

### High: registration blocked

- A user cannot complete a step of a record, such as declare, validate, register, print or correct, and there is no other way to do it.
- A user cannot sign in, or a page that a step needs does not load.

### Medium: workaround exists

- A user can complete the step in another way, for example with a reload or from another page.
- Only some users, some event types or some country configurations have the problem, and they have a workaround.
- A test is flaky, and the Root cause stage did not find a cause in the product yet.

### Low: cosmetic

- The problem does not stop or change any step: for example the layout, a text, a translation or a colour.

When the Root cause stage finds that a flaky test shows a problem in the product, it sets the Severity again from the rules above.

## Priority

Priority is the order of the work. Each heading below is the name of an option of the field `Priority ` (the name ends with a space).

### High priority

- The Severity is Critical.
- The Severity is High, and a released version has the problem.
- A flaky test failed on its first attempt in 20% or more of the runs in 7 days, because then a retry often fails too and blocks a merge.

### Medium priority

- The Severity is High, and only `develop` has the problem.
- The Severity is Medium.
- Every other flaky test.

### Low priority

- The Severity is Low.

### Icebox

- Only a person chooses Icebox. An agent never does.
