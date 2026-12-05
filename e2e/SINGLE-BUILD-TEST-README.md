# Russian Wikipedia Single Build Test

The test loads the Russian single build on the [Russian Wikipedia test page](https://ru.wikipedia.org/wiki/Обсуждение_участника:Jack_who_built_the_house/CD_test_page). It checks that a parsed comment and a Russian reply control are visible.

The browser test command builds the asset before running the test.

```bash
npm run test:browser -- single-build-russian.spec.js
```
