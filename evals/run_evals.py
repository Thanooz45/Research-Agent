import json
from pathlib import Path

def main():
    rows=[json.loads(line) for line in Path(__file__).with_name("golden_claims.jsonl").read_text().splitlines() if line.strip()]
    assert rows and all({"query","expected_claims","expected_status","must_cite_substring"}<=row.keys() for row in rows)
    print(f"Validated {len(rows)} golden evaluation fixtures (model-backed thresholds require configured providers).")

if __name__=="__main__": main()
