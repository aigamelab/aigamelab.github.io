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
        page.screenshot(path=f"/tmp/he_char_{w}.png")

    # 转身一圈看背面轮廓（种子精灵背面不该再出穿模/奇怪遮挡）
    start(page, "pistol")
    page.keyboard.down("KeyD")
    page.wait_for_timeout(2200)
    page.keyboard.up("KeyD")
    page.wait_for_timeout(400)
    page.screenshot(path="/tmp/he_char_back.png")

    browser.close()
