from scripts.marketwatch_sampling import (
    normalize_symbol,
    project_row,
    rows_from,
    select_symbols,
    unique_symbol_map,
)


def test_normalize_symbol_handles_arabic_persian_forms_and_digits():
    assert normalize_symbol(" آ‌س پ ۱۲۳ ") == "آسپ123"
    assert normalize_symbol("كالا") == "کالا"


def test_rows_from_accepts_wrapped_marketwatch_payload():
    assert rows_from({"marketwatch": [{"lva": "نماد"}]}) == [{"lva": "نماد"}]


def test_select_symbols_excludes_duplicates_and_keeps_stable_order():
    tse = [
        {"instrumentName": "بتا"},
        {"instrumentName": "آلفا"},
        {"instrumentName": "آلفا"},
        {"instrumentName": "گاما"},
    ]
    market = [
        {"lva": "گاما"},
        {"lva": "آلفا"},
        {"lva": "بتا"},
    ]
    assert select_symbols(tse, market) == ["بتا", "گاما"]


def test_project_row_preserves_raw_nested_and_compact_values():
    tse = project_row(
        {
            "lastPrice": {"value": 1234, "state": 0},
            "tradeVolume": {"value": 5678, "state": 0},
        },
        "TSE",
    )
    market = project_row({"pdv": 1234, "qtj": 5678}, "TSETMC")
    assert tse["last"] == {
        "raw": {"value": 1234, "state": 0},
        "value": 1234,
    }
    assert market["volume"] == {"raw": 5678, "value": 5678}


def test_unique_symbol_map_drops_ambiguous_duplicates():
    rows = [{"lva": "الف"}, {"lva": "الف"}, {"lva": "ب"}]
    result = unique_symbol_map(rows, "lva")
    assert list(result) == ["ب"]
