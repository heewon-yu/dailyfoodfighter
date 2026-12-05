#!/usr/bin/env python3
"""힐튼 월별 달력 수집기·웹큐 워커 오프라인 단위 테스트 — 네트워크·브라우저를 쓰지 않는다.

    python3 hotel/scripts/test_hilton_calendar_collector.py
"""
from __future__ import annotations

import contextlib
import io
import json
import os
import pathlib
import sys
import tempfile
import time
import unittest
from datetime import timedelta
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import hilton_calendar_collector as hc  # noqa: E402
import hilton_queue_worker as hw  # noqa: E402

POINTS_STANDARD = ("Best price, December 2 through December 3, 80,000 Points per night for 1 night. "
                   "Standard Room Reward. Choose room.")
POINTS_PREMIUM = ("December 5 through December 6, 274,000 Points per night for 1 night. "
                  "Premium Room Rewards. Choose room.")
SOLD_OUT = "Hotel sold out for December 8."
CASH = ("December 2 through December 3, ₩574,200 average per night for 1 night. "
        "Honors Discount. Choose room.")
USD_CASH = ("December 2 through December 3, $420 average per night for 1 night. "
            "Honors Discount. Choose room.")
EUR_CASH = ("December 2 through December 3, €380 average per night for 1 night. "
            "Honors Discount. Choose room.")
CODE_CASH = ("December 2 through December 3, USD 450 average per night for 1 night. "
             "Honors Discount. Choose room.")


class ParseTests(unittest.TestCase):
    def test_points_standard(self):
        row = hc.parse_day_label(POINTS_STANDARD, "2026-12")
        self.assertEqual(row, {"date": "2026-12-02", "points": 80000, "cashKrw": None,
                               "rewardType": "standard"})

    def test_points_premium(self):
        row = hc.parse_day_label(POINTS_PREMIUM, "2026-12")
        self.assertEqual((row["date"], row["points"], row["rewardType"]),
                         ("2026-12-05", 274000, "premium"))

    def test_sold_out_label(self):
        row = hc.parse_day_label(SOLD_OUT, "2026-12")
        self.assertEqual((row["date"], row["rewardType"], row["points"]),
                         ("2026-12-08", "sold_out", None))

    def test_cash_label(self):
        row = hc.parse_day_label(CASH, "2026-12")
        self.assertEqual((row["date"], row["cashKrw"], row["points"]),
                         ("2026-12-02", 574200, None))

    def test_non_krw_cash_is_not_stored(self):
        # 호텔 기본 통화가 JPY 인 화면을 그대로 읽으면 원화처럼 보이는 사고가 난다 — 저장하지 않는다.
        row = hc.parse_day_label("December 9 through December 10, ¥96,991 average per night "
                                 "for 1 night. Honors Discount. Choose room.", "2026-12")
        self.assertIsNone(row["cashKrw"])

    def test_unrelated_labels_ignored(self):
        for label in ("", "Choose room.", "Best price", "January 2027"):
            self.assertIsNone(hc.parse_day_label(label, "2026-12"), label)

    def test_other_month_january_labels(self):
        """2026-12-02 실서버 January 2027 탭 라벨 — 월 인자를 바꿔도 날짜가 맞아야 한다."""
        premium = hc.parse_day_label("January 1 through January 2, 286,000 Points per night "
                                     "for 1 night. Premium Room Rewards. Choose room.", "2027-01")
        self.assertEqual((premium["date"], premium["points"], premium["rewardType"]),
                         ("2027-01-01", 286000, "premium"))
        standard = hc.parse_day_label("Best price, January 3 through January 4, 80,000 Points per "
                                      "night for 1 night. Standard Room Reward. Choose room.",
                                      "2027-01")
        self.assertEqual((standard["date"], standard["points"]), ("2027-01-03", 80000))
        tail = "Best price, January 31 through February 1, 80,000 Points per night for 1 night. " \
               "Standard Room Reward. Choose room."
        self.assertEqual(hc.parse_day_label(tail, "2027-01")["date"], "2027-01-31")

    def test_past_day_label_parses_as_date(self):
        # 'December 1.' 은 지난 날짜(disabled) 라벨 — 날짜로는 읽고 병합에서 걸러진다.
        row = hc.parse_day_label("December 1.", "2026-12")
        self.assertEqual((row["date"], row["rewardType"]), ("2026-12-01", "unknown"))
        self.assertEqual(hc.merge_month("2026-12", [row], [], today="2026-12-02"), [])

    def test_month_boundaries(self):
        self.assertEqual(hc.resolve_date("2026-12", "January", 1), "2027-01-01")
        self.assertEqual(hc.resolve_date("2027-01", "December", 31), "2026-12-31")
        self.assertEqual(hc.resolve_date("2027-01", "January", 31), "2027-01-31")

    def test_month_helpers(self):
        self.assertEqual(hc.month_tab_names("2027-01"), ("January 2027", "Jan 2027"))
        self.assertEqual((hc.month_days("2026-12"), hc.month_days("2027-02"),
                          hc.month_days("2028-02")), (31, 28, 29))
        with self.assertRaises(ValueError):
            hc.month_from_str("2027-13")


class UrlTests(unittest.TestCase):
    def test_calendar_url_uses_measured_path(self):
        url = hc.build_month_url("selcici", "2027-01", 2, arrival="2026-12-03")
        self.assertIn("/en/book/reservation/flexibledates/", url)
        self.assertNotIn("flexible-dates", url)     # 이 경로는 404 (2026-12-02 실측)
        self.assertIn("ctyhocn=SELCICI", url)
        self.assertIn("arrivalDate=2026-12-03", url)
        self.assertIn("departureDate=2026-12-04", url)
        self.assertIn("redeemPts=true", url)
        self.assertIn("room1NumAdults=2", url)

    def test_default_arrival_uses_target_month_start(self):
        url = hc.build_month_url("SELCICI", "2027-03", 2)
        self.assertIn("arrivalDate=2027-03-01", url)
        self.assertIn("departureDate=2027-03-02", url)

    def test_current_or_past_month_never_uses_a_past_arrival(self):
        month = hc.now_kst().strftime("%Y-%m")
        url = hc.build_month_url("SELCICI", month, 2)
        tomorrow = (hc.now_kst().date() + timedelta(days=1)).isoformat()
        self.assertIn(f"arrivalDate={tomorrow}", url)

    def test_unexpected_playwright_error_is_returned_instead_of_killing_worker(self):
        with mock.patch.object(hc, "collect_month", side_effect=RuntimeError("fixture timeout")):
            result = hc.collect_and_ingest("SELCICI", "2027-03", 2,
                                           "http://127.0.0.1:9224", "token")
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["reason"], "COLLECT_RuntimeError")
        self.assertFalse(result["blocked"])


class MergeTests(unittest.TestCase):
    def setUp(self):
        self.points = [hc.parse_day_label(POINTS_STANDARD, "2026-12"),
                       hc.parse_day_label(POINTS_PREMIUM, "2026-12"),
                       hc.parse_day_label(SOLD_OUT, "2026-12")]
        self.cash = [hc.parse_day_label(CASH, "2026-12")]

    def test_merge_combines_points_and_cash(self):
        days = hc.merge_month("2026-12", self.points, self.cash, today="2026-12-01")
        self.assertEqual(len(days), 3)
        self.assertEqual((days[0]["points"], days[0]["cashKrw"]), (80000, 574200))
        self.assertEqual(days[0]["valuePerPoint"], 7.18)
        self.assertEqual(days[2]["rewardType"], "sold_out")

    def test_past_and_other_month_dropped(self):
        days = hc.merge_month("2026-12", self.points, self.cash, today="2026-12-03")
        self.assertEqual(days[0]["date"], "2026-12-05")
        self.assertEqual(hc.merge_month("2027-01", self.points, self.cash, today="2026-12-01"), [])

    def test_cash_only_day_kept(self):
        days = hc.merge_month("2026-12", [], self.cash, today="2026-12-01")
        self.assertEqual((len(days), days[0]["points"], days[0]["cashKrw"]), (1, None, 574200))

    def test_tax_flag_is_carried(self):
        days = hc.merge_month("2026-12", self.points, self.cash, today="2026-12-01",
                              tax_included=False)
        self.assertFalse(days[0]["taxIncluded"])

    def test_all_sold_out_guard(self):
        self.assertTrue(hc.all_sold_out([{"rewardType": "sold_out"} for _ in range(30)]))
        self.assertFalse(hc.all_sold_out([{"rewardType": "sold_out"}, {"rewardType": "standard"}]))
        self.assertFalse(hc.all_sold_out([{"rewardType": "sold_out"}] * 5))


class CurrencySelectionTests(unittest.TestCase):
    """`Select currency` — KRW 우선, 없으면 USD→EUR→JPY→GBP→페이지 기본(2026-12-02 지시)."""

    KRW = {"value": "KRW", "label": "South Korean Won (KRW)"}
    USD = {"value": "USD", "label": "US Dollar (USD)"}
    EUR = {"value": "EUR", "label": "Euro (EUR)"}
    JPY = {"value": "JPY", "label": "Japanese Yen (JPY)"}
    GBP = {"value": "GBP", "label": "British Pound (GBP)"}
    SGD = {"value": "SGD", "label": "SGD - Singapore Dollar"}
    THB = {"value": "THB", "label": "THB - Thai Baht"}

    def test_krw_wins_when_present(self):
        self.assertEqual(hc.pick_currency([self.USD, self.KRW]), ("KRW", "KRW"))

    def test_usd_first_when_krw_missing(self):
        self.assertEqual(hc.pick_currency([self.EUR, self.USD, self.JPY]), ("USD", "USD"))

    def test_priority_order_eur_jpy_gbp(self):
        self.assertEqual(hc.pick_currency([self.GBP, self.JPY, self.EUR])[0], "EUR")
        self.assertEqual(hc.pick_currency([self.GBP, self.JPY])[0], "JPY")
        self.assertEqual(hc.pick_currency([self.GBP, self.SGD])[0], "GBP")

    def test_page_default_when_no_priority_currency(self):
        self.assertEqual(hc.pick_currency([self.SGD, self.THB], default="THB"), ("THB", "THB"))
        self.assertEqual(hc.pick_currency([self.SGD, self.THB]), (None, None))
        self.assertEqual(hc.pick_currency([]), (None, None))

    def test_option_code_from_label_and_name(self):
        self.assertEqual(hc.option_currency_code("17", "USD - US Dollar"), "USD")
        self.assertEqual(hc.option_currency_code("", "South Korean Won"), "KRW")
        self.assertEqual(hc.option_currency_code("usd", ""), "USD")
        self.assertIsNone(hc.option_currency_code("Standard Room", "Standard Room"))

    def test_currency_select_is_recognised(self):
        self.assertTrue(hc.is_currency_select({"label": "Select currency", "options": [self.USD]}))
        self.assertFalse(hc.is_currency_select({
            "label": "Rooms", "options": [{"value": "1", "label": "1 Room"}]}))

    def test_currency_from_tax_line(self):
        self.assertEqual(hc.currency_from_name("South Korean Won"), "KRW")
        self.assertEqual(hc.currency_from_name("US dollars"), "USD")
        self.assertEqual(hc.currency_from_name("Japanese yen"), "JPY")
        self.assertIsNone(hc.currency_from_name("gibberish"))

    def test_north_korean_won_cannot_pass_as_krw(self):
        self.assertEqual(hc.currency_from_name("North Korean Won"), "KPW")
        self.assertEqual(hc.currency_from_name("South Korean Won"), "KRW")
        self.assertIsNone(hc.option_currency_code("KRW", "North Korean Won"))
        self.assertIsNone(hc.option_currency_code("KPW", "North Korean Won"))
        self.assertFalse(hc.tax_currency_agrees({"taxCurrency": "North Korean Won"}, "KRW"))
        self.assertFalse(hc.label_currency_ok("KPW 493 average per night", "KRW"))
        self.assertIsNone(hc.detect_cash_currency({"taxCurrency": "North Korean Won"}))
        self.assertIsNone(hc.krw_amount(493, "KPW", 1.0, "KPW"))

    def test_macao_pataca_is_explicit_and_not_krw(self):
        self.assertEqual(hc.currency_from_name("Macau Pataca"), "MOP")
        self.assertEqual(hc.option_currency_code("mop", "Macau Pataca"), "MOP")
        self.assertEqual(hc.parse_cash_amount("MOP 2,060 average per night", "MOP"), (2060.0, "MOP"))
        self.assertEqual(hc.parse_cash_amount("MOP$ 2,060 average per night", "MOP"), (2060.0, "MOP"))
        self.assertFalse(hc.label_currency_ok("MOP 2060 average per night", "KRW"))
        self.assertEqual(hc.krw_amount(2060, "MOP", 177.5, "MOP"), 365650)

    def test_detect_cash_currency(self):
        self.assertEqual(hc.detect_cash_currency({"taxCurrency": "US dollars"}), "USD")
        self.assertEqual(hc.detect_cash_currency({"taxCurrency": "Thai baht"}), "THB")
        self.assertEqual(hc.detect_cash_currency({"days": [{"label": USD_CASH}]}), None)
        self.assertEqual(hc.detect_cash_currency({"days": [{"label": EUR_CASH}]}), "EUR")
        self.assertEqual(hc.detect_cash_currency({"days": [{"label": CASH}]}), "KRW")
        self.assertEqual(hc.detect_cash_currency({}), None)


class CashConversionTests(unittest.TestCase):
    """KRW 미지원 호텔 — 다른 통화 현금가 × 실시간 환율 → cashKrw(원화 오독 방지)."""

    def test_usd_amount_converted(self):
        row = hc.parse_day_label(USD_CASH, "2026-12", currency="USD", rate=1350.5)
        self.assertEqual(row["cashKrw"], 567210)
        self.assertEqual(row["date"], "2026-12-02")

    def test_explicit_code_before_and_after(self):
        before = hc.parse_day_label(CODE_CASH, "2026-12", currency="USD", rate=1350)
        self.assertEqual(before["cashKrw"], 607500)
        after = hc.parse_day_label("December 3 through December 4, 450 USD average per night "
                                  "for 1 night. Honors Discount.", "2026-12", currency="USD", rate=1350)
        self.assertEqual(after["cashKrw"], 607500)

    def test_euro_converted(self):
        row = hc.parse_day_label(EUR_CASH, "2026-12", currency="EUR", rate=1500)
        self.assertEqual(row["cashKrw"], 570000)

    def test_ambiguous_dollar_needs_currency(self):
        self.assertEqual(hc.parse_cash_amount("$420 average per night"), (420.0, None))
        self.assertEqual(hc.parse_cash_amount("$420 average per night", "CAD"), (420.0, "CAD"))
        # 통화 선택이 없으면 저장하지 않는다(기존 규칙)
        self.assertIsNone(hc.parse_day_label(USD_CASH, "2026-12")["cashKrw"])

    def test_currency_mismatch_is_dropped(self):
        row = hc.parse_day_label(EUR_CASH, "2026-12", currency="USD", rate=1350.5)
        self.assertIsNone(row["cashKrw"])

    def test_missing_rate_leaves_cash_empty(self):
        row = hc.parse_day_label(USD_CASH, "2026-12", currency="USD", rate=None)
        self.assertIsNone(row["cashKrw"])
        self.assertEqual(hc.fetch_krw_rate("KRW"), 1.0)

    def test_won_label_kept_under_foreign_selection(self):
        row = hc.parse_day_label(CASH, "2026-12", currency="USD", rate=1350)
        self.assertEqual(row["cashKrw"], 574200)

    def test_converted_cash_makes_value_per_point(self):
        points = [hc.parse_day_label(POINTS_STANDARD, "2026-12")]
        cash = [hc.parse_day_label(USD_CASH, "2026-12", currency="USD", rate=1350.5)]
        days = hc.merge_month("2026-12", points, cash, today="2026-12-01")
        self.assertEqual((days[0]["cashKrw"], days[0]["valuePerPoint"]), (567210, 7.09))
        self.assertEqual(days[0]["currency"], "KRW")

    def test_failed_fx_keeps_points_only(self):
        points = [hc.parse_day_label(POINTS_STANDARD, "2026-12")]
        cash = [hc.parse_day_label(USD_CASH, "2026-12", currency="USD", rate=None)]
        days = hc.merge_month("2026-12", points, cash, today="2026-12-01")
        self.assertEqual((days[0]["points"], days[0]["cashKrw"], days[0]["valuePerPoint"]),
                         (80000, None, None))


class ReadCashMonthTests(unittest.TestCase):
    """read_cash_month — 통화 결정 → 환율 → 라벨 파싱 배선."""

    @staticmethod
    def data(currency=None, labels=None, tax="US dollars"):
        return {"days": [{"label": label} for label in (labels or [USD_CASH])],
                "loading": False, "cashCurrency": currency, "taxCurrency": tax}

    def test_converts_selected_currency(self):
        page = mock.Mock()
        with mock.patch.object(hc, "read_mode", return_value=self.data("USD")), \
                mock.patch.object(hc, "fetch_krw_rate", return_value=1350.5) as fx:
            out = hc.read_cash_month(page, "2026-12")
        self.assertEqual((out["currency"], out["rate"], out["rows"][0]["cashKrw"]),
                         ("USD", 1350.5, 567210))
        fx.assert_called_once()
        page.wait_for_timeout.assert_not_called()

    def test_detects_currency_when_select_unreadable(self):
        page = mock.Mock()
        with mock.patch.object(hc, "read_mode", return_value=self.data(None)), \
                mock.patch.object(hc, "fetch_krw_rate", return_value=1350.5) as fx:
            out = hc.read_cash_month(page, "2026-12")
        fx.assert_called_once_with("USD", log=mock.ANY)
        self.assertEqual(out["rows"][0]["cashKrw"], 567210)

    def test_unknown_currency_keeps_cash_empty_without_fx(self):
        page = mock.Mock()
        with mock.patch.object(hc, "read_mode",
                               return_value=self.data(None, tax=None)), \
                mock.patch.object(hc, "fetch_krw_rate") as fx:
            out = hc.read_cash_month(page, "2026-12")
        fx.assert_not_called()
        self.assertIsNone(out["currency"])
        self.assertIsNone(out["rows"][0]["cashKrw"])

    def test_fx_failure_keeps_cash_empty(self):
        page = mock.Mock()
        with mock.patch.object(hc, "read_mode", return_value=self.data("USD")), \
                mock.patch.object(hc, "fetch_krw_rate", return_value=None):
            out = hc.read_cash_month(page, "2026-12")
        self.assertIsNone(out["rate"])
        self.assertIsNone(out["rows"][0]["cashKrw"])

    def test_stale_currency_labels_trigger_one_retry(self):
        page = mock.Mock()
        stale_label = ("December 2 through December 3, ฿14,800 average per night for 1 night. "
                       "Honors Discount. Choose room.")
        stale = self.data("USD", labels=[stale_label], tax="US dollars")   # 이전 통화(THB) 라벨
        fresh = self.data("USD", labels=[USD_CASH], tax="US dollars")
        with mock.patch.object(hc, "read_mode", return_value=stale), \
                mock.patch.object(hc, "read_calendar", return_value=fresh), \
                mock.patch.object(hc, "fetch_krw_rate", return_value=1350.5):
            out = hc.read_cash_month(page, "2026-12")
        page.wait_for_timeout.assert_called_once_with(2500)
        self.assertEqual(out["rows"][0]["cashKrw"], 567210)

    def test_krw_hotel_uses_rate_one(self):
        page = mock.Mock()
        with mock.patch.object(hc, "read_mode",
                               return_value=self.data("KRW", labels=[CASH],
                                                     tax="South Korean Won")), \
                mock.patch.object(hc, "fetch_krw_rate") as fx:
            out = hc.read_cash_month(page, "2026-12")
        fx.assert_not_called()
        self.assertEqual((out["currency"], out["rate"], out["rows"][0]["cashKrw"]),
                         ("KRW", 1.0, 574200))


class CashUnitGuardTests(unittest.TestCase):
    """2026-12-02 콘래드 서울(SELCICI) 사고 회귀 — 통화·단위 오류는 D1에 들어가지 않는다.

    사고 모양: 실제 ₩574,200 짜리 날짜가 58,378원(원/P 0.73)으로 30일 전부 같은 비율로
    작아졌다. 라벨 기호는 ₩ 라서 통화 대조만으로는 못 걸렀다.
    """

    SCALED = 9.8359                      # 사고 당시 실제 원화가에 곱해진 배율의 역수

    def incident_month(self):
        rows = []
        for day, krw in ((2, 574200), (3, 554400), (4, 742500), (5, 935550), (6, 594000)):
            cash = int(round(krw / self.SCALED))
            rows.append({"date": f"2026-12-{day:02d}", "points": 80000, "cashKrw": cash,
                         "rewardType": "standard", "valuePerPoint": round(cash / 80000, 2)})
        return rows

    def test_incident_month_is_dropped(self):
        cleaned, guard = hc.sanitize_cash(self.incident_month())
        self.assertEqual(guard["reason"], "value_per_point_out_of_band")
        self.assertEqual(guard["dropped"], 5)
        self.assertTrue(all(row["cashKrw"] is None and row["valuePerPoint"] is None
                            for row in cleaned))

    def test_incident_keeps_points(self):
        cleaned, _guard = hc.sanitize_cash(self.incident_month())
        self.assertTrue(all(row["points"] == 80000 for row in cleaned))

    def test_real_december_sample_is_kept(self):
        rows = [{"date": "2026-12-02", "points": 80000, "cashKrw": 574200, "valuePerPoint": 7.18},
                {"date": "2026-12-05", "points": 277000, "cashKrw": 935550, "valuePerPoint": 3.38},
                {"date": "2026-12-13", "points": 80000, "cashKrw": 479864, "valuePerPoint": 6.0}]
        cleaned, guard = hc.sanitize_cash(rows)
        self.assertEqual(guard["dropped"], 0)
        self.assertEqual([row["cashKrw"] for row in cleaned], [574200, 935550, 479864])

    def test_single_out_of_band_day_is_cleared(self):
        rows = [{"date": "2026-12-02", "points": 80000, "cashKrw": 574200, "valuePerPoint": 7.18},
                {"date": "2026-12-03", "points": 80000, "cashKrw": 51000, "valuePerPoint": 0.64},
                {"date": "2026-12-04", "points": 80000, "cashKrw": 690000, "valuePerPoint": 8.63}]
        cleaned, guard = hc.sanitize_cash(rows)
        self.assertEqual(guard["dropped"], 1)
        self.assertEqual([row["cashKrw"] for row in cleaned], [574200, None, 690000])

    def test_high_side_outlier_is_cleared(self):
        rows = [{"date": "2026-12-02", "points": 80000, "cashKrw": 574200, "valuePerPoint": 7.18},
                {"date": "2026-12-03", "points": 80000, "cashKrw": 690000, "valuePerPoint": 8.63},
                {"date": "2026-12-04", "points": 80000, "cashKrw": 99_000_000,
                 "valuePerPoint": 1237.5}]
        cleaned, guard = hc.sanitize_cash(rows)
        self.assertEqual((guard["dropped"], cleaned[2]["cashKrw"]), (1, None))

    def test_tax_line_disagreement_drops_cash(self):
        page = mock.Mock()
        data = {"days": [{"label": CASH}], "loading": False, "cashCurrency": "KRW",
                "taxCurrency": "Japanese Yen"}
        with mock.patch.object(hc, "read_mode", return_value=data), \
                mock.patch.object(hc, "fetch_krw_rate") as fx:
            out = hc.read_cash_month(page, "2026-12")
        fx.assert_not_called()
        self.assertFalse(out["verified"])
        self.assertEqual(out["guard"], "cash_currency_unverified")
        self.assertIsNone(out["rows"][0]["cashKrw"])

    def test_yen_labels_never_become_won(self):
        page = mock.Mock()
        yen = ("December 2 through December 3, ¥65,176 average per night for 1 night. "
               "Honors Discount. Choose room.")
        data = {"days": [{"label": yen}], "loading": False, "cashCurrency": "KRW",
                "taxCurrency": None}
        with mock.patch.object(hc, "read_mode", return_value=data):
            out = hc.read_cash_month(page, "2026-12")
        self.assertFalse(out["verified"])
        self.assertIsNone(out["rows"][0]["cashKrw"])

    def test_recovery_reload_fixes_currency(self):
        page = mock.Mock()
        broken = {"days": [{"label": CASH}], "loading": False, "cashCurrency": "KRW",
                  "taxCurrency": "Japanese Yen"}
        fixed = {"days": [{"label": CASH}], "loading": False, "cashCurrency": "KRW",
                 "taxCurrency": "South Korean Won"}
        with mock.patch.object(hc, "read_mode", return_value=broken), \
                mock.patch.object(hc, "reload_with_currency", return_value=fixed):
            out = hc.read_cash_month(page, "2026-12", hotel="SELCICI")
        self.assertTrue(out["verified"])
        self.assertEqual((out["rows"][0]["cashKrw"], out["guard"]), (574200, None))

    def test_jpy_hotel_still_converted(self):
        """정상 해외 호텔(JPY)은 그대로 환산된다 — 가드의 오탐이 없어야 한다."""
        page = mock.Mock()
        yen = ("December 2 through December 3, ¥137,178 average per night for 1 night. "
               "Honors Discount. Choose room.")
        data = {"days": [{"label": yen}], "loading": False, "cashCurrency": "JPY",
                "taxCurrency": "Japanese Yen"}
        with mock.patch.object(hc, "read_mode", return_value=data), \
                mock.patch.object(hc, "fetch_krw_rate", return_value=8.3233):
            out = hc.read_cash_month(page, "2026-12")
        self.assertTrue(out["verified"])
        self.assertEqual(out["rows"][0]["cashKrw"], 1141774)


class FxRateTests(unittest.TestCase):
    """실시간 환율 — 1회 조회 후 메모리·파일 캐시(6시간), 실패 시 None."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = pathlib.Path(self.temp.name) / "rates.json"
        self.addCleanup(self.temp.cleanup)
        hc._RATE_MEMORY.clear()
        self.addCleanup(hc._RATE_MEMORY.clear)

    def test_krw_needs_no_lookup(self):
        with mock.patch.object(hc, "http_json") as http:
            self.assertEqual(hc.fetch_krw_rate("KRW"), 1.0)
        http.assert_not_called()

    def test_primary_api_then_cached(self):
        payload = (200, {"base_code": "USD", "rates": {"KRW": 1350.5}})
        with mock.patch.object(hc, "http_json", return_value=payload) as http:
            rate = hc.fetch_krw_rate("USD", cache_path=self.path)
            again = hc.fetch_krw_rate("USD", cache_path=self.path)
        self.assertEqual((rate, again), (1350.5, 1350.5))
        self.assertEqual(http.call_count, 1)
        self.assertEqual(http.call_args[0][0], "https://open.er-api.com/v6/latest/USD")
        self.assertTrue(self.path.is_file())
        stored = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(stored["rates"]["USD"]["rate"], 1350.5)

    def test_falls_back_to_frankfurter(self):
        answers = [(503, {"error": "network_error"}), (200, {"rates": {"KRW": 9.53}})]
        with mock.patch.object(hc, "http_json", side_effect=answers) as http:
            rate = hc.fetch_krw_rate("JPY", cache_path=self.path)
        self.assertEqual(rate, 9.53)
        self.assertEqual(http.call_count, 2)
        self.assertIn("frankfurter", http.call_args_list[1][0][0])

    def test_base_code_mismatch_is_not_trusted(self):
        answers = [(200, {"base_code": "EUR", "rates": {"KRW": 1500}}),
                   (200, {"rates": {"KRW": 1480.0}})]
        with mock.patch.object(hc, "http_json", side_effect=answers) as http:
            self.assertEqual(hc.fetch_krw_rate("USD", cache_path=self.path), 1480.0)
        self.assertEqual(http.call_count, 2)

    def test_both_apis_fail_returns_none_and_caches_nothing(self):
        with mock.patch.object(hc, "http_json",
                               return_value=(0, {"error": "network_error"})):
            self.assertIsNone(hc.fetch_krw_rate("GBP", cache_path=self.path))
        self.assertFalse(self.path.exists())
        self.assertIsNone(hc.cached_rate("GBP", self.path))

    def test_disk_cache_survives_process_memory(self):
        self.path.write_text(json.dumps({"rates": {"THB": {"rate": 39.4,
                                                         "fetchedAt": time.time()}}}),
                             encoding="utf-8")
        with mock.patch.object(hc, "http_json") as http:
            self.assertEqual(hc.fetch_krw_rate("THB", cache_path=self.path), 39.4)
        http.assert_not_called()

    def test_stale_disk_cache_is_refreshed(self):
        self.path.write_text(json.dumps({"rates": {"THB": {"rate": 1.0,
                                                         "fetchedAt": time.time() - 86400}}}),
                             encoding="utf-8")
        fresh = (200, {"base_code": "THB", "rates": {"KRW": 39.4}})
        with mock.patch.object(hc, "http_json", return_value=fresh):
            self.assertEqual(hc.fetch_krw_rate("THB", cache_path=self.path), 39.4)

    def test_memory_ttl_expires(self):
        hc.store_rate("SGD", 1000.0, self.path, now=time.time() - hc.RATE_CACHE_TTL - 10)
        self.assertIsNone(hc.cached_rate("SGD", self.path))
        hc.store_rate("SGD", 1000.0, self.path)
        self.assertEqual(hc.cached_rate("SGD", self.path), 1000.0)

    def test_bad_rates_are_ignored(self):
        for value in (None, 0, -5, "x"):
            payload = (200, {"base_code": "USD", "rates": {"KRW": value}})
            with mock.patch.object(hc, "http_json", return_value=payload):
                self.assertIsNone(hc.fetch_krw_rate("USD", cache_path=self.path))
            hc._RATE_MEMORY.clear()


class CashCurrencyWaitTests(unittest.TestCase):
    """통화 전환 직후 남는 이전 통화 라벨을 새 라벨과 구분한다(특히 $ 를 쓰는 나라 사이)."""

    THB_CASH = ("December 2 through December 3, ฿14,800 average per night for 1 night. "
                "Honors Discount. Choose room.")

    class FakePage:
        def __init__(self, frames):
            self.frames = list(frames)
            self.waits = []

        def evaluate(self, script, *args):
            if len(self.frames) > 1:
                return self.frames.pop(0)
            return self.frames[0]

        def wait_for_timeout(self, ms):
            self.waits.append(ms)

    @staticmethod
    def frame(labels):
        return {"days": [{"label": label} for label in labels], "loading": False}

    def test_matching_labels_need_no_wait(self):
        page = self.FakePage([self.frame([USD_CASH])])
        self.assertEqual(hc.wait_cash_currency(page, "2026-12", "USD"), "match")
        self.assertEqual(page.waits, [])

    def test_stale_foreign_labels_wait_for_rerender(self):
        page = self.FakePage([self.frame([self.THB_CASH]), self.frame([self.THB_CASH]),
                              self.frame([USD_CASH])])
        self.assertEqual(hc.wait_cash_currency(page, "2026-12", "USD"), "match")
        self.assertEqual(page.waits, [600, 600])

    def test_soldout_month_returns_immediately(self):
        page = self.FakePage([self.frame([SOLD_OUT])])
        self.assertEqual(hc.wait_cash_currency(page, "2026-12", "USD"), "soldout")
        self.assertEqual(page.waits, [])

    def test_timeout_when_labels_never_change(self):
        page = self.FakePage([self.frame([self.THB_CASH])])
        self.assertEqual(hc.wait_cash_currency(page, "2026-12", "USD", timeout_ms=0), "timeout")

    def test_labels_match_currency(self):
        self.assertTrue(hc.labels_match_currency([USD_CASH], "USD"))
        self.assertTrue(hc.labels_match_currency([CASH], "USD"))         # 원화 표기는 그대로 인정
        self.assertFalse(hc.labels_match_currency([self.THB_CASH], "USD"))
        self.assertFalse(hc.labels_match_currency([CODE_CASH], "CAD"))
        self.assertFalse(hc.labels_match_currency([], "USD"))


class ReadyStateTests(unittest.TestCase):
    """달 전환 로딩 자리표시자를 '진짜 매진'과 구분한다(2026-12-02 실측)."""

    @staticmethod
    def data(labels: list[str], loading: bool = False) -> dict:
        return {"days": [{"label": label} for label in labels], "loading": loading}

    def test_priced_month(self):
        data = self.data(["Best price, January 3 through January 4, 80,000 Points per night "
                          "for 1 night. Standard Room Reward. Choose room."])
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=False), "priced")

    def test_loading_placeholder_is_not_sold_out(self):
        data = self.data([f"Hotel sold out for January {day}." for day in range(1, 32)], loading=True)
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=False), "loading")

    def test_really_sold_out_after_loading(self):
        data = self.data([f"Hotel sold out for January {day}." for day in range(1, 32)], loading=False)
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=False), "soldout")

    def test_other_month_cells_are_ignored(self):
        data = self.data(["Best price, December 2 through December 3, 80,000 Points per night "
                          "for 1 night. Standard Room Reward. Choose room."])
        self.assertEqual(hc.month_cell_labels(data, "2027-01"), [])
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=False), "loading")

    def test_cash_mode_needs_cash_labels(self):
        data = self.data(["Best price, January 3 through January 4, 80,000 Points per night "
                          "for 1 night. Standard Room Reward. Choose room."])
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=True), "loading")

    def test_live_december_sample(self):
        """2026-12-02 실서버에서 긁은 현금 라벨 30건이 전부 판독되어야 한다."""
        sample = json.loads((HERE / "data" / "calendar" / "live-sample-2026-12-cash.json")
                            .read_text(encoding="utf-8"))
        rows = [hc.parse_day_label(label, "2026-12") for label in sample["labels"]]
        rows = [row for row in rows if row]
        self.assertEqual(len(rows), len(sample["labels"]))
        priced = [row for row in rows if row["cashKrw"]]
        self.assertEqual(len(priced), 29)                     # 8일은 매진(라벨 1건)
        self.assertEqual(priced[0]["cashKrw"], 574200)
        self.assertEqual(priced[0]["date"], "2026-12-02")
        self.assertTrue(all(row["date"].startswith("2026-12") for row in rows))
        days = hc.merge_month("2026-12", rows, rows, today="2026-12-01")
        self.assertEqual(len(days), 30)
        self.assertEqual(hc.month_ready_state(self.data(sample["labels"]), "2026-12",
                                             want_cash=True), "priced")


class CooldownTests(unittest.TestCase):
    """힐튼 전용 쿨다운 파일 — 마일지도 파일과 섞이지 않아야 한다."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        self.patchers = [
            mock.patch.object(hw, "RUNTIME", self.root),
            mock.patch.object(hw, "COOLDOWN_FILE", self.root / "hilton-cooldown.json"),
        ]
        for patcher in self.patchers:
            patcher.start()
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(lambda: [p.stop() for p in self.patchers])

    def test_write_and_read(self):
        self.assertIsNone(hw.cooldown_until())
        not_before = hw.write_cooldown("HALT_HTTP_403")
        self.assertTrue((self.root / "hilton-cooldown.json").is_file())
        payload = json.loads((self.root / "hilton-cooldown.json").read_text())
        self.assertEqual(payload["reason"], "HALT_HTTP_403")
        self.assertEqual(payload["not_before"], not_before)
        self.assertIsNotNone(hw.cooldown_until())

    def test_expired_cooldown_is_ignored(self):
        past = (hw.now_kst() - timedelta(minutes=1)).isoformat()
        (self.root / "hilton-cooldown.json").write_text(json.dumps({"not_before": past}))
        self.assertIsNone(hw.cooldown_until())

    def test_clear_cooldown(self):
        hw.write_cooldown("HALT_CAPTCHA")
        hw.clear_cooldown()
        self.assertIsNone(hw.cooldown_until())


class IndependenceTests(unittest.TestCase):
    """2026-12-02 유희원 님 — 힐튼 워커는 마일지도와 완전히 독립해서 돈다."""

    def test_milemap_gate_helpers_are_gone(self):
        for name in ("hilton_turn", "milemap_status", "milemap_runtime",
                     "milemap_rest_until", "milemap_blocked", "borrow_schedule_lock"):
            self.assertFalse(hasattr(hw, name), f"{name} 는 제거돼야 한다")

    def test_default_profile_is_hilton(self):
        with mock.patch.dict(os.environ, {"HILTON_CHROME_PROFILE": ""}):
            os.environ.pop("HILTON_CHROME_PROFILE", None)
            profile = hw.chrome_profile()
        self.assertEqual(profile, str(pathlib.Path.home() / ".hilton-chrome-stable"))
        self.assertNotIn("milemap", profile)

    def test_profile_env_wins(self):
        with mock.patch.dict(os.environ, {"HILTON_CHROME_PROFILE": "/tmp/hilton-prof"}):
            self.assertEqual(hw.chrome_profile(), "/tmp/hilton-prof")

    def test_ensure_chrome_uses_hilton_profile_on_9224(self):
        opened = []

        def fake_run(argv, **kwargs):
            opened.append(argv)
            return mock.Mock()

        with mock.patch.object(hw, "cdp_ready", return_value=False), \
                mock.patch.object(hw.sys, "platform", "darwin"), \
                mock.patch.object(hw.subprocess, "run", side_effect=fake_run), \
                mock.patch.object(hw.time, "sleep", lambda *_: None), \
                mock.patch.dict(os.environ, {"HILTON_CHROME_PROFILE": ""}):
            os.environ.pop("HILTON_CHROME_PROFILE", None)
            ready = hw.ensure_chrome("http://127.0.0.1:9224", log=lambda *_: None, wait_seconds=0)
        self.assertFalse(ready, "CDP 가 응답하지 않으면 대기 뒤 실패로 끝난다")
        self.assertTrue(opened, "Chrome 실행을 시도해야 한다")
        argv = opened[0]
        self.assertIn("--remote-debugging-port=9224", argv)
        self.assertIn(f"--user-data-dir={pathlib.Path.home() / '.hilton-chrome-stable'}", argv)
        self.assertFalse(any("milemap-chrome" in str(arg) for arg in argv))

    def test_dry_run_snapshot_has_no_milemap_gate(self):
        output = io.StringIO()
        with mock.patch.object(collector_module(), "read_token", return_value="tok"), \
                mock.patch.object(hw, "cdp_ready", return_value=True), \
                contextlib.redirect_stdout(output):
            code = hw.main(["--dry-run"])
        self.assertEqual(code, 0)
        payload = json.loads(output.getvalue())
        self.assertTrue(payload["independent"])
        self.assertEqual(payload["browser"]["profile"], hw.chrome_profile())
        self.assertNotIn("milemap", json.dumps(payload))


class PortIsolationTests(unittest.TestCase):
    """2026-12-02 유희원 님 — 힐튼은 CDP 포트도 분리한다(마일지도 9223 / 힐튼 9224)."""

    def test_worker_default_port_is_9224(self):
        self.assertEqual(hw.DEFAULT_CDP_PORT, 9224)
        self.assertEqual(hw.cdp_url({}), "http://127.0.0.1:9224")

    def test_collector_default_cdp_is_9224(self):
        self.assertEqual(hc.DEFAULT_CDP_PORT, 9224)
        self.assertEqual(hc.DEFAULT_CDP, "http://127.0.0.1:9224")
        with mock.patch.object(hc, "collect_and_ingest", return_value={"status": "ok"}) as collect:
            hc.main(["--once", "--hotel-code", "SELCICI", "--month", "2027-01", "--dry-run"])
        self.assertEqual(collect.call_args.args[3], "http://127.0.0.1:9224")

    def test_hilton_cdp_env_wins(self):
        self.assertEqual(hw.cdp_url({"HILTON_CDP": "http://127.0.0.1:9333"}),
                         "http://127.0.0.1:9333")

    def test_ensure_chrome_opens_the_port_from_url(self):
        opened = []
        with mock.patch.object(hw, "cdp_ready", return_value=False), \
                mock.patch.object(hw.sys, "platform", "darwin"), \
                mock.patch.object(hw.subprocess, "run",
                                  side_effect=lambda argv, **kw: opened.append(argv)), \
                mock.patch.object(hw.time, "sleep", lambda *_: None):
            hw.ensure_chrome("http://127.0.0.1:9224", log=lambda *_: None, wait_seconds=0)
        self.assertIn("--remote-debugging-port=9224", opened[0])

    def test_no_leftover_9223_in_hotel_scripts(self):
        """9223 은 '마일지도 포트'라고 밝히는 설명에만 남고, 기본값·인자·plist 에는 없어야 한다."""
        forbidden = ("127.0.0.1:9223", "--remote-debugging-port=9223", "= 9223", "없으면 9223")
        offenders = []
        for path in sorted(HERE.rglob("*")):
            if not path.is_file() or "__pycache__" in path.parts or path == pathlib.Path(__file__):
                continue
            if not path.name.endswith((".py", ".sh", ".plist", ".md")):
                continue
            for number, line in enumerate(path.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
                if any(token in line for token in forbidden):
                    offenders.append(f"{path.relative_to(HERE)}:{number}")
                if path.suffix == ".plist" and "9223" in line:
                    offenders.append(f"{path.relative_to(HERE)}:{number}")
        self.assertEqual(offenders, [], f"기본값으로 쓰인 옛 포트 9223: {offenders}")

    def test_launchd_plist_has_no_hardcoded_cdp(self):
        """plist 가 HILTON_CDP 를 박아 두면 새 기본값(9224)이 무시된다 — 환경변수는 비워 둔다."""
        plist = (HERE / "imac" / "com.hilton.queue-worker.plist").read_text(encoding="utf-8")
        self.assertNotIn("HILTON_CDP", plist)
        for name in ("install_hilton_worker.sh", "run_hilton_worker.sh"):
            script = (HERE / "imac" / name).read_text(encoding="utf-8")
            self.assertNotIn("HILTON_CDP=", script, f"{name} 에 HILTON_CDP 하드코딩이 있다")


class RestartWatchTests(unittest.TestCase):
    """수집기뿐 아니라 워커 파일 자체가 바뀌어도 재시작을 감지한다."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        self.collector_file = self.root / "hilton_calendar_collector.py"
        self.worker_file = self.root / "hilton_queue_worker.py"
        for path in (self.collector_file, self.worker_file):
            path.write_text("# code\n", encoding="utf-8")
        self.code_base = self.collector_file.stat().st_mtime
        self.worker_base = self.worker_file.stat().st_mtime
        for patcher in (mock.patch.object(hw, "CODE_FILE", self.collector_file),
                        mock.patch.object(hw, "WORKER_FILE", self.worker_file)):
            patcher.start()
            self.addCleanup(patcher.stop)

    def changed(self):
        return hw.code_changed(code_mtime=self.code_base, worker_mtime=self.worker_base)

    def test_no_change(self):
        self.assertFalse(self.changed())

    def test_collector_change(self):
        os.utime(self.collector_file, (self.code_base + 30, self.code_base + 30))
        self.assertTrue(self.changed())

    def test_worker_change(self):
        os.utime(self.worker_file, (self.worker_base + 30, self.worker_base + 30))
        self.assertTrue(self.changed())


class WorkerFlowTests(unittest.TestCase):
    """큐 1건 처리 — 네트워크는 collector.http_json 만 mock 한다."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        self.reports = []
        self.posts = []
        patchers = [
            mock.patch.object(hw, "RUNTIME", self.root),
            mock.patch.object(hw, "COOLDOWN_FILE", self.root / "hilton-cooldown.json"),
            mock.patch.object(hw, "STATUS_LOG", self.root / "status.json"),
            mock.patch.object(hw, "ensure_chrome", lambda url, log=None, wait_seconds=30: True),
        ]
        for patcher in patchers:
            patcher.start()
            self.addCleanup(patcher.stop)
        self.args = mock.Mock(attach="http://127.0.0.1:9224", api_base="https://example.test/api/hotel",
                              dry_run=False, timeout_ms=1000)

    def fake_report(self, token, item_id, status, reason=None, note=None):
        self.reports.append({"id": item_id, "status": status, "reason": reason, "note": note})
        return 200, {"ok": True, "requeued": False}

    def test_fresh_item_skips_browser(self):
        item = {"id": 7, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2, "retryCount": 0}
        with mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(collector_module(), "collect_and_ingest") as collect:
            outcome = hw.handle_item(item, {"fresh": True, "hours": 3.0, "collected_at": "x"},
                                     "tok", self.args)
        collect.assert_not_called()
        self.assertEqual(outcome["status"], "ok")
        self.assertEqual(self.reports[0]["status"], "done")
        self.assertIn("skipped_fresh", self.reports[0]["note"])

    def test_collect_success_reports_done(self):
        item = {"id": 8, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2}
        result = {"status": "ok", "days": 31, "meta": {"standard": 20, "premium": 5, "soldOut": 2}}
        with mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(collector_module(), "collect_and_ingest", return_value=result):
            outcome = hw.handle_item(item, {"fresh": False}, "tok", self.args)
        self.assertEqual(outcome["status"], "ok")
        self.assertEqual(self.reports[0]["status"], "done")
        self.assertIn("days=31", self.reports[0]["note"])

    def test_collect_failure_reports_failed_not_stop(self):
        item = {"id": 9, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2}
        result = {"status": "failed", "reason": "HALT_CALENDAR_EMPTY", "detail": "0건"}
        with mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(collector_module(), "collect_and_ingest", return_value=result):
            outcome = hw.handle_item(item, {"fresh": False}, "tok", self.args)
        self.assertEqual(outcome["status"], "failed")
        self.assertEqual(self.reports[0]["status"], "failed")
        self.assertEqual(self.reports[0]["reason"], "HALT_CALENDAR_EMPTY")

    def test_403_writes_hilton_cooldown_and_stops(self):
        item = {"id": 10, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2}
        result = {"status": "failed", "reason": "HALT_HTTP_403", "detail": "calendar",
                  "blocked": True}
        with mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(hw, "post_status", lambda *a, **k: 200), \
                mock.patch.object(hw, "claim",
                                  lambda token: (200, {"item": item, "fresh": {"fresh": False},
                                                       "counts": {"pending": 0, "processing": 1}})), \
                mock.patch.object(collector_module(), "collect_and_ingest", return_value=result):
            outcome = hw.run_round("tok", self.args)
        self.assertEqual(outcome["status"], "cooldown")
        self.assertTrue((self.root / "hilton-cooldown.json").is_file())
        self.assertEqual(json.loads((self.root / "hilton-cooldown.json").read_text())["reason"],
                         "HALT_HTTP_403")

    def test_queue_is_claimed_without_milemap_check(self):
        """마일지도가 바쁘든 말든 힐튼 큐는 즉시 1건을 가져온다(완전 독립)."""
        claimed = []
        statuses = []
        item = {"id": 21, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2}
        result = {"status": "ok", "days": 31, "meta": {"standard": 20}}
        with mock.patch.object(hw, "claim",
                               lambda token: claimed.append(token) or (200, {
                                   "item": item, "fresh": {"fresh": False},
                                   "counts": {"pending": 3, "processing": 1}})), \
                mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(hw, "post_status",
                                  lambda *a, **k: statuses.append((a, k)) or 200), \
                mock.patch.object(collector_module(), "collect_and_ingest", return_value=result):
            outcome = hw.run_round("tok", self.args)
        self.assertEqual(claimed, ["tok"], "마일지도 확인 없이 큐를 바로 인출한다")
        self.assertEqual(outcome["status"], "ok")
        self.assertEqual(statuses[0][0][:2], ("tok", "running"))
        self.assertNotIn("reason", statuses[0][1])

    def test_idle_when_queue_empty(self):
        with mock.patch.object(hw, "claim",
                               lambda token: (200, {"item": None, "counts": {"pending": 0}})), \
                mock.patch.object(hw, "post_status", lambda *a, **k: 200):
            outcome = hw.run_round("tok", self.args)
        self.assertEqual(outcome["status"], "idle")
        self.assertEqual(outcome["reason"], "QUEUE_EMPTY")

    def test_missing_browser_is_reported_not_collected(self):
        item = {"id": 11, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2}
        with mock.patch.object(hw, "ensure_chrome", lambda *a, **k: False), \
                mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(collector_module(), "collect_and_ingest") as collect:
            outcome = hw.handle_item(item, {"fresh": False}, "tok", self.args)
        collect.assert_not_called()
        self.assertEqual((outcome["status"], outcome["reason"]), ("failed", "CHROME_NOT_READY"))
        self.assertEqual(self.reports[0]["reason"], "CHROME_NOT_READY")

    def test_queue_auth_failure_stops(self):
        with mock.patch.object(hw, "claim", lambda token: (403, {"error": "forbidden"})), \
                mock.patch.object(hw, "post_status", lambda *a, **k: 200):
            outcome = hw.run_round("tok", self.args)
        self.assertEqual(outcome["status"], "stop")
        self.assertEqual(outcome["reason"], "QUEUE_AUTH_403")


def collector_module():
    """worker 가 import 한 수집기 모듈 — patch 대상이 worker 쪽 이름이 되도록 돌려준다."""
    return hw.collector


if __name__ == "__main__":
    unittest.main(verbosity=2)
