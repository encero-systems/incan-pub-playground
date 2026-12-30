---
name: incan-application
description: Write, inspect and test Incan application code in .incn files and loaf.toml projects. Both Hello, Universe and Skylog run on 0.5.1. Compiler context requires the 0.6 preview.
---

# Develop an Incan application

Check the installed version and read local project instructions first. The [starter guide](./llms.txt) includes the complete first run. On an existing project, follow its manifest and test layout. Keep changes in Incan.

## Find the relevant code

On 0.5.1, read the source and tests directly. On the 0.6 preview, run `incan inspect codegraph src --task greet --budget 1400 --format compact` for Hello or `incan inspect codegraph src --query callers duplicate` for Skylog.
Start with the task match. Check why each neighbor was selected and distinguish checked calls from syntax-only evidence. Inspect tests separately, since this query covers src only.
Use `incan inspect codegraph src --stale SNAPSHOT` with the returned snapshot identifier after edits. Refresh stale context. Unresolved edges can hide dependencies.

## Write Incan

- Declare exported functions with `pub def`. Annotate parameters and the return type.
- Use `mut` for reassignment, lowercase `true` and `false`, and `println` for terminal output.
- Import the public function by module name. See the [language reference](https://incan.io/dev/language/reference/language/) before guessing an API.
- Preserve the existing project's dependencies. Use the standard library first.

```incan
from hello import greet
from std.testing import assert_eq

def test_ada() -> None:
    assert_eq(greet("Ada"), "Hello, Ada!")
```

## Verify a change

Run `incan test tests/test_hello.incn` in the hello project or `incan test tests/test_sky.incn` in Skylog. Read the first failure, fix its cause and rerun. Check the program with `incan check src/main.incn` and run it with `incan run src/main.incn`. Report precisely what passed, what was skipped and what remains uncertain. A focused test cannot certify unrelated code.
