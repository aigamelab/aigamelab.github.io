from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.goto("http://localhost:5173")
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(500)
    page.locator("#go").click()
    page.wait_for_timeout(600)

    # 切到星球视角，看整颗星球（海水层最容易在这里看出穿模）
    page.locator("#zoomBtn").click()
    page.wait_for_timeout(1800)
    page.screenshot(path="/tmp/he_planet.png")

    # 走向海边
    page.keyboard.down("KeyW")
    page.wait_for_timeout(6000)
    page.keyboard.up("KeyW")
    page.wait_for_timeout(300)
    page.screenshot(path="/tmp/he_planet2.png")

    browser.close()
