"""Classify local process evidence without publishing arbitrary solver output."""

import re


class SolverError(Exception):
    """Workspace-safe description plus structured evidence for a failed run."""

    def __init__(
        self,
        message: str,
        code: str = "invalid_output",
        *,
        exit_code: int | None = None,
        target: str | None = None,
    ):
        super().__init__(message)
        self.code = code
        self.exit_code = exit_code
        self.target = target

    def failure(self, stage: str) -> dict:
        return {
            "stage": stage,
            "code": self.code,
            "exit_code": self.exit_code,
            "target": self.target,
        }


# Inspect both streams, including bare messages without an Error/Warning prefix.
# A failed intermediate strategy can be followed by a fallback and a valid-looking file.
_SINGULAR = re.compile(r"(?<!non-)\bsingular\s+matrix\b", re.I)
_TARGET = re.compile(
    r"\bsingular\s+matrix[^\r\n]*?\bcheck node\s+"
    r"(n[1-9][0-9]{0,8}|[vleh][a-z0-9_]{1,23}#branch)(?=\s|$)",
    re.I | re.ASCII,
)
_CONVERGENCE = re.compile(
    r"\b(?:dc solution failed|(?:gmin|source) stepping failed|transient op failed|"
    r"time\s*step too small|iteration limit (?:reached|exceeded)|too many iterations|"
    r"(?:failed to|could not|did not|does not|cannot|can't) converge|"
    r"no convergence(?! problems?\b)|non[- ]?convergence|"
    r"convergence (?:problem|failure|failed)|"
    r"operating point could not be simulated successfully)\b",
    re.I,
)
_ABORTED = re.compile(
    r"^\s*(?:run\s+)?(?:simulation(?:\(s\))?|analysis)\s+(?:aborted|interrupted)\b",
    re.I | re.M,
)
_ERROR = re.compile(r"^\s*(?:(?:fatal|error)\b|doAnalyses:)", re.I | re.M)
_WARNING = re.compile(r"^\s*warning\b", re.I | re.M)


def check_process(output: str, exit_code: int) -> None:
    """Prefer a specific numerical diagnostic to a generic exit or abort message."""
    if _SINGULAR.search(output):
        match = _TARGET.search(output)
        target = match[1].upper() if match else None
        detail = f" at {target}" if target else ""
        raise SolverError(
            f"ngspice reported a singular matrix{detail}. Check DC paths to ground, "
            "ideal voltage source or inductor loops and extreme resistance ratios.",
            "singular_matrix",
            target=target,
            exit_code=exit_code,
        )
    if _CONVERGENCE.search(output):
        code = "convergence"
        message = (
            "ngspice reported a convergence problem. Review source polarities, "
            "component values, units and DC paths to ground."
        )
    elif _ERROR.search(output):
        code = "solver_error"
        message = "ngspice reported an error. Review the generated input and run logs."
    elif _ABORTED.search(output):
        code = "aborted"
        message = "ngspice interrupted the analysis. Review the input and run logs."
    elif exit_code:
        code = "nonzero_exit"
        message = f"ngspice exited with code {exit_code}. Check the run logs."
    elif _WARNING.search(output):
        code = "solver_warning"
        message = (
            "ngspice reported a warning. Check values and units against the run logs "
            "before using this circuit."
        )
    else:
        return
    raise SolverError(message, code, exit_code=exit_code)
