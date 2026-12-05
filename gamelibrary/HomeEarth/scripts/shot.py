import time
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.goto("http://localhost:5173")
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(500)
    page.screenshot(path="/tmp/he_menu.png")

    # 开始冒险
    go = page.locator("#go")
    if go.count():
        go.click()
    page.wait_for_timeout(600)
    page.screenshot(path="/tmp/he_play_start.png")

    # 走一段路，看移动中的姿态，顺便看地形/水体
    page.keyboard.down("KeyW")
    page.wait_for_timeout(2500)
    page.keyboard.up("KeyW")
    page.wait_for_timeout(300)
    page.screenshot(path="/tmp/he_play_walk.png")

    # 转个身找找山/草丛密集处，贴近水岸看穿模
    page.keyboard.down("KeyD")
    page.wait_for_timeout(1500)
    page.keyboard.up("KeyD")
    page.keyboard.down("KeyW")
    page.wait_for_timeout(4000)
    page.keyboard.up("KeyW")
    page.wait_for_timeout(300)
    page.screenshot(path="/tmp/he_play_explore.png")

    browser.close()
