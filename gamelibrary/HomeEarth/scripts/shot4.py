import json
from playwright.sync_api import sync_playwright

META = {"dust": 500, "lv": {"w_shotgun": 1, "w_bomb": 1}}


def start(page, weapon):
    page.evaluate(
        "([m, w]) => { localStorage.setItem('homeEarthMeta', m);"
        "localStorage.setItem('homeEarthWeapon', w); }",
        [json.dumps(META), weapon],
    )
    page.reload()
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(800)
    page.locator("#go").click()
    page.wait_for_timeout(900)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.goto("http://localhost:5173")
    page.wait_for_load_state("networkidle")

    for w in ["pistol", "shotgun", "bomb"]:
        start(page, w)
        page.mouse.move(640, 400)
        for _ in range(6):
            page.mouse.wheel(0, -120)
            page.wait_for_timeout(120)
        page.wait_for_timeout(700)
        page.screenshot(path=f"/tmp/he_close_{w}.png")

    browser.close()
