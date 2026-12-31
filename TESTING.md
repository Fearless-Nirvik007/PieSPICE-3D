# Development checks

Run checks from the repository root using local dependencies. At this checkpoint only the environment is present. No application test suite or CI workflow exists yet.

```powershell
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\pytest.exe --version
.\.venv\Scripts\ruff.exe --version
npm.cmd ls --depth=0
.\node_modules\.bin\tsc.cmd --version
.\node_modules\.bin\vite.cmd --version
.\node_modules\.bin\playwright.cmd --version
ngspice_con.exe --version
```

Step 5 will establish repeatable automated checks. Add independent electrical expectations, project round trips and offline browser interaction tests as their features become available. Report skipped checks and failures. See [validation](VALIDATION.md) before claiming physical accuracy.
