from __future__ import annotations

# Approximate USD per 1M tokens (input, output) for cost accounting.
_PRICING_PER_MILLION: dict[str, tuple[float, float]] = {
    "gemini": (0.15, 0.60),
    "gemini-2.5-pro": (1.25, 10.0),
    "gemini-2.5-flash": (0.15, 0.60),
    "gemini-4-hydrogen": (0.30, 1.20),
    "groq": (0.15, 0.60),
}


def estimate_cost_usd(model: str, prompt_tokens: int, completion_tokens: int) -> float:
    lowered = (model or "").lower()
    in_rate, out_rate = _PRICING_PER_MILLION.get("gemini", (0.15, 0.60))
    for key, rates in _PRICING_PER_MILLION.items():
        if key in lowered:
            in_rate, out_rate = rates
            break
    cost = (max(0, prompt_tokens) * in_rate + max(0, completion_tokens) * out_rate) / 1_000_000.0
    return round(cost, 6)
