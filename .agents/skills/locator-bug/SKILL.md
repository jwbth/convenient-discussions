---
name: locator-bug
description: "Diagnose and fix CD's “Couldn't find the comment/section in the source code” error or a wrong wikitext span for a rendered comment or section. A link to the target is enough to start."
---

## 1. Capture the failed lookup

If the report gives enough wikitext and rendered data to get a red replay, start there. For a link-only report, open the link as given and load the dev build. Decode the fragment with `mw.util.percentDecodeFragment(location.hash.slice(1))`. Use `cd.api.getCommentById(fragment)` for a CD comment ID, `cd.api.getCommentByDtId(fragment)` for a DiscussionTools comment ID, or `cd.api.getSectionById(fragment)` for a heading anchor. If an alternate anchor scrolls to the heading, use the heading's own ID. For a missing DiscussionTools comment, see the `Special:GoToComment` lookup in the [parser-bug skill](../parser-bug/SKILL.md).

Repeat the reported form action, starting with Reply on the linked target if the action is unspecified. If Reply succeeds and the link still leaves the failing action or comment ambiguous, ask for that detail. At `CommentSource.locate` or `SectionSource.locate`, capture context code, comment or section data, and `isInSectionContext`. Keep the source page title and revision with the capture. If the rendered target itself has wrong boundaries or properties, use `parser-bug`.

`loadContextCode` can retry in source-page code after a section lookup fails. A comment can fail at the section locator before it reaches the comment locator. Follow the attempts through to the one that explains the reported error. For a transcluded discussion, check which page supplied the code.

If you need the original section wikitext separately, run `new mw.Api().get({ action: 'parse', oldid, section, prop: 'wikitext', formatversion: 2 })` in the wiki tab and read `parse.wikitext`. Use the section index for that revision. To replay the failure, prefer the exact code CD received, since the revision loaded for editing can differ from the rendered one.

## 2. Replay and isolate

Put the captured inputs into [CommentSource.test.js](../../../tests/CommentSource.test.js) or [SectionSource.test.js](../../../tests/SectionSource.test.js). Build authors with `userRegistry.get(name)`, including the nested author in section data, because the locators compare user objects by identity. The tests initialize Commons globals. Match the reported wiki's configuration and timestamp tools if they affect the fixture.

Assert the expected source slice and watch the test fail with a missing source or a wrong slice. Minimize one input at a time. Keep the signature syntax and any neighboring comments or headings needed to reproduce the candidate selection.

- **Comment**. Compare `extractSignatures(contextCode)` with the captured author and timestamp before inspecting scores. If the candidate vanishes at the signature filter, change one signature feature per run while holding the rendered identity fixed. For templates, compare the source arguments with the rendered signature, including explicit parameter names and an omitted timestamp. If the candidate survives the filter, inspect `calculateMatchScore` for the expected and selected spans.
- **Section**. Check whether the heading survives masking and is recognized. Then inspect the score for that heading, including the oldest signature. Section and page context use different scoring inputs, so replay with the captured context flag.

## 3. Verify

Fix the first stage that diverges and run the minimized regression again. For a wrong-span bug, keep the competing candidate in the test. Reopen the original form in the browser and confirm CD locates the expected source.
