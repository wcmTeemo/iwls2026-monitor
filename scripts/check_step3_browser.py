"""Browser smoke checks for all three static dashboard routes. Requires Playwright."""
import argparse

from playwright.sync_api import expect, sync_playwright


def check(browser, origin):
    page = browser.new_page(viewport={"width": 1366, "height": 900})
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.goto(origin + "/#step=pools")
    expect(page.locator("#view-pools")).to_be_visible()
    expect(page.locator("#pool-cases tbody tr").first).to_be_visible()
    page.goto(origin + "/#step=pools&case=ex243")
    expect(page.locator("#view-pool-case")).to_be_visible()
    expect(page.locator("#pc-chart svg")).to_be_visible()
    page.goto(origin + "/#step=evo")
    expect(page.locator("#view-overview")).to_be_visible()
    expect(page.locator("#cases tbody tr").first).to_be_visible()
    page.goto(origin + "/#step=evo&case=ex243")
    expect(page.locator("#view-bench")).to_be_visible()
    expect(page.locator("#pareto svg")).to_be_visible()
    page.locator("nav [data-step=step3]").click()
    expect(page.locator("#step3-detail-title")).to_contain_text("ex243")
    expect(page.locator("#step3-chart svg")).to_be_visible()
    expect(page.locator("#focus-name")).to_have_text("ex243")
    page.keyboard.press("ArrowRight")
    expect(page.locator("#step3-detail-title")).to_contain_text("ex244")
    page.keyboard.press("Escape")
    expect(page.locator("#step3-version-table")).to_be_visible()
    expect(page.locator("#step3-kpis .kpi")).to_have_count(10)
    page.keyboard.press("/")
    expect(page.locator("#step3-filter")).to_be_focused()
    page.locator("#step3-filter").fill("ex255")
    expect(page.locator("#step3-results tbody tr")).to_have_count(1)
    page.locator("#step3-filter").fill("")
    page.locator("#cat-filter button[data-cats=none]").click()
    expect(page.locator("#step3-results tbody tr")).to_have_count(0)
    page.locator("#cat-boxes input").first.check()
    expect(page.locator("#step3-results tbody tr").first).to_be_visible()
    visible_cases = page.locator("#step3-results tbody tr").count()
    assert visible_cases < 100
    expect(page.locator("#step3-version-table tbody tr").first).to_contain_text(f"{visible_cases} / 100")
    page.locator("#cat-filter button[data-cats=all]").click()
    expect(page.locator("#step3-results tbody tr")).to_have_count(100)
    page.locator("#step3-results button[data-sort=gain]").click()
    expect(page.locator("#step3-results th[aria-sort=descending]")).to_contain_text("Δ Score")
    page.select_option("#step3-experiment", "v5-smoke")
    expect(page.locator("#step3-meta")).to_contain_text("全賽 2/100")
    page.locator("#step3-results a", has_text="ex243").click()
    expect(page.locator("#step3-detail-meta")).to_contain_text("未納入")
    expect(page.locator("#step3-chart svg")).to_be_visible()
    page.goto(origin + "/#step=step3&case=ex255&exp=v5-study")
    expect(page.locator("#step3-meta")).to_contain_text("全賽 8/100")
    expect(page.locator("#step3-chart svg")).to_be_visible()
    baseline_chart = page.locator("#step3-chart svg").inner_html()
    page.locator("#step3-zoom-in").click()
    assert page.locator("#step3-chart svg").inner_html() != baseline_chart
    page.locator("#step3-reset").click()
    assert page.locator("#step3-chart svg").inner_html() == baseline_chart
    chart = page.locator("#step3-chart svg")
    chart.scroll_into_view_if_needed()
    box = chart.bounding_box()
    x, y = box["x"] + box["width"] * .55, box["y"] + box["height"] * .45
    page.mouse.move(x, y)
    page.mouse.wheel(0, -140)
    page.wait_for_function("before => document.querySelector('#step3-chart svg').innerHTML !== before",
                           arg=baseline_chart)
    zoomed_chart = chart.inner_html()
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 65, y + 15, steps=4)
    page.mouse.up()
    assert chart.inner_html() != zoomed_chart
    page.locator("#step3-reset").click()
    legend = page.locator("#step3-legend [data-series=raw]")
    legend.click()
    expect(legend).to_have_attribute("aria-pressed", "true")
    page.locator("#step3-log").uncheck()
    page.select_option("#step3-pool", "aigs_v5g")
    expect(page.locator("#step3-legend")).to_contain_text("Stage 1 · aigs_v5g")
    page.locator('#step3-chart [data-point="final:10:233"]').click()
    expect(page.locator("#step3-trace")).to_contain_text("Joint structural hashing")
    expect(page.locator("#step3-trace")).to_contain_text("ABC post-optimization")
    expect(page.locator("#step3-matrix td").first).to_be_visible()
    page.select_option("#step3-matrix-metric", "jaccard")
    expect(page.locator("#step3-matrix td").first).to_have_text("1.000")
    page.goto(origin + "/#step=step3&case=ex255&exp=v3-union")
    page.select_option("#step3-baseline", "abc")
    expect(page.locator("#step3-meta")).to_contain_text("V3 ABC-only M0/B")
    page.locator("#step3-refresh").click()
    expect(page.locator("#step3-refresh-status")).to_contain_text("已重新檢查")
    assert not errors, errors
    page.close()


def check_mobile_and_missing(browser, origin):
    page = browser.new_page(viewport={"width": 390, "height": 844}, color_scheme="dark", is_mobile=True)
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/#step=step3")
    expect(page.locator("#step3-versions")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.goto(origin + "/#step=step3&case=ex255&exp=v5-study")
    expect(page.locator("#step3-chart svg")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.route("**/data/cross_aig/index.json", lambda route: route.fulfill(status=503, body="unavailable"))
    page.locator("#step3-refresh").click()
    expect(page.locator("#step3-refresh-status")).to_contain_text("上一份有效資料")
    expect(page.locator("#step3-chart svg")).to_be_visible()
    page.reload()
    expect(page.locator("#step3-meta")).to_have_text("第三步資料目前無法讀取。")
    expect(page.locator("#step3-refresh")).to_be_enabled()
    page.unroute("**/data/cross_aig/index.json")
    page.locator("#step3-refresh").click()
    expect(page.locator("#step3-chart svg")).to_be_visible()
    assert not errors, errors
    page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="http://127.0.0.1:8765")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        check(browser, args.origin.rstrip("/"))
        check_mobile_and_missing(browser, args.origin.rstrip("/"))
        browser.close()
    print("Step 1–3 desktop, mobile, trace and stale/empty snapshot browser checks passed.")


if __name__ == "__main__":
    main()
