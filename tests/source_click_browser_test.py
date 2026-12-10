"""Mouse source navigation with real encrypted synthetic vaults in Linux Brave."""
import asyncio
import json
import os
from pathlib import Path
import shutil
import tempfile

from playwright.async_api import async_playwright, expect
from fixture_vault import seed_personal, seed_team, PASSWORD

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / 'work' / os.environ.get('OCI_TEST_RELEASE', 'v3.1.1/source-click')
BRAVE = '/home/codex/workspaces/oci-login-companion/work/v1.3.1/brave/brave'
PERSONAL = {'id': 'personal', 'tenancy': 'example-personal', 'name': '가상 개인',
            'username': 'personal@example.invalid', 'password': ' synthetic secret ', 'bypassCode': '000123'}
TEAM = {**PERSONAL, 'id': 'team', 'tenancy': 'example-team', 'name': '가상 팀'}
checks = []


def ok(text):
    checks.append(text)
    print('PASS', text, flush=True)


async def pressed(page, active):
    for name in ['accounts-tab', 'team-tab', 'cli-tab']:
        await expect(page.locator('#' + name)).to_have_attribute('aria-pressed', str(name == active).lower())


async def main():
    WORK.mkdir(parents=True, exist_ok=True)
    shots = WORK / 'screenshots'
    shots.mkdir(exist_ok=True)
    errors, requests = [], []
    with tempfile.TemporaryDirectory(dir=WORK) as temp:
        temp = Path(temp)
        extension = temp / 'extension'
        shutil.copytree(ROOT / 'extension', extension)
        async with async_playwright() as playwright:
            context = await playwright.chromium.launch_persistent_context(
                str(temp / 'profile'), executable_path=BRAVE, headless=True,
                viewport={'width': 780, 'height': 580},
                args=['--no-sandbox', '--disable-extensions-except=' + str(extension), '--load-extension=' + str(extension)])
            await context.route('https://**/*', lambda route: (requests.append(route.request.url), route.abort())[1])
            worker = context.service_workers[0] if context.service_workers else await context.wait_for_event('serviceworker')
            origin = 'chrome-extension://' + worker.url.split('/')[2]
            page = await context.new_page()
            page.on('pageerror', lambda error: errors.append(str(error)))
            await page.goto(origin + '/popup.html')
            await page.wait_for_timeout(250)
            await page.evaluate("chrome.storage.local.set({onboarding:{complete:true,version:1},settings:{mode:'local',fileKind:'picker'}})")
            await seed_personal(page, [PERSONAL])
            await page.reload()
            await expect(page.locator('#detail-title')).to_have_text(PERSONAL['tenancy'])
            for selector, label in [('accounts-tab', '개인'), ('team-tab', '팀 파일'), ('cli-tab', 'CLI')]:
                await expect(page.locator('#' + selector)).to_be_visible()
                await expect(page.locator('#' + selector)).to_contain_text(label)
            await page.locator('#team-tab').click()
            await expect(page.locator('#settings-dialog')).to_be_visible()
            assert await page.locator('[name=mode][value=file]').is_checked()
            assert await page.evaluate("async()=>(await chrome.storage.local.get('settings')).settings.mode") == 'local'
            await page.locator('#close-settings').click()
            ok('visible Personal/Team file/CLI buttons let an unbound team click open file setup without changing personal storage')

            await seed_team(page, [TEAM])
            await page.evaluate("async()=>{const m=await import('./lib/appearance.js');await m.appearancePatch('local',{mode:'dark',accent:'#a477ff'});await m.appearancePatch('file',{mode:'light',accent:'#65a8ff'});}")
            await page.reload()
            await expect(page.locator('#detail-title')).to_have_text(TEAM['tenancy'])
            binding = await page.evaluate("async()=>(await(await import('./lib/db.js')).handleEntryGet()).key")
            ciphertext = await page.evaluate("async()=>await(await(await(await import('./lib/db.js')).handleGet()).getFile()).text()")
            personal_cipher = await page.evaluate("chrome.storage.local.get('personalVault')")
            await page.locator('#accounts-tab').click()
            await expect(page.locator('#detail-title')).to_have_text(PERSONAL['tenancy'])
            await expect(page.locator('#search')).to_be_focused()
            await pressed(page, 'accounts-tab')
            await expect(page.locator('#theme-context')).to_have_text('개인 테마')
            ok('Personal click selects the local vault and its own theme, with search focus and accurate current-button state')

            await page.locator('#search').fill('no-match')
            await page.locator('#team-tab').click()
            await expect(page.locator('#detail-title')).to_have_text(TEAM['tenancy'])
            await expect(page.locator('#search')).to_be_focused()
            await expect(page.locator('#search')).to_have_value('')
            await expect(page.locator('#theme-context')).to_have_text('팀 테마')
            await pressed(page, 'team-tab')
            assert await page.evaluate("async()=>(await(await import('./lib/db.js')).handleEntryGet()).key") == binding
            assert await page.evaluate("async()=>await(await(await(await import('./lib/db.js')).handleGet()).getFile()).text()") == ciphertext
            assert await page.evaluate("chrome.storage.local.get('personalVault')") == personal_cipher
            ok('Team file click opens the bound encrypted file, clears search and preserves both ciphertexts and file binding')

            await page.reload()
            await expect(page.locator('#detail-title')).to_have_text(TEAM['tenancy'])
            await pressed(page, 'team-tab')
            await page.screenshot(path=str(shots / '01-team-780.png'))
            ok('reopening restores the selected team file and marks only Team file as current')

            await page.locator('#cli-tab').click()
            await expect(page.locator('#cli-workspace')).to_be_visible()
            await pressed(page, 'cli-tab')
            await page.locator('#accounts-tab').click()
            await expect(page.locator('#detail-title')).to_have_text(PERSONAL['tenancy'])
            await pressed(page, 'accounts-tab')
            await page.locator('#cli-tab').click()
            await page.locator('#team-tab').click()
            await expect(page.locator('#detail-title')).to_have_text(TEAM['tenancy'])
            await pressed(page, 'team-tab')
            ok('Personal and Team file clicks work directly from independent CLI without requiring keyboard shortcuts')

            await page.locator('#edit').click()
            await page.locator('#p-name').fill('작성 중 별칭')
            await page.locator('#accounts-tab').evaluate('(button)=>button.click()')
            await expect(page.locator('#edit-dialog')).to_be_visible()
            await expect(page.locator('#p-name')).to_have_value('작성 중 별칭')
            assert await page.evaluate("async()=>(await chrome.storage.local.get('settings')).settings.mode") == 'file'
            await page.keyboard.press('Escape')
            ok('an open account draft prevents a source button from changing its target or discarding typed values')

            await page.locator('#accounts-tab').click()
            await expect(page.locator('#detail-title')).to_have_text(PERSONAL['tenancy'])
            await page.evaluate("""()=>{window.permissionState='denied';window.permissionCalls=0;
                FileSystemFileHandle.prototype.queryPermission=async()=>permissionState;
                FileSystemFileHandle.prototype.requestPermission=()=>{permissionCalls++;window.activated=navigator.userActivation.isActive;return new Promise(r=>window.resolvePermission=r);};}""")
            await page.locator('#team-tab').click()
            await page.wait_for_function('typeof resolvePermission==="function"')
            for selector in ['accounts-tab', 'team-tab', 'cli-tab']:
                await expect(page.locator('#' + selector)).to_be_disabled()
            assert await page.evaluate('permissionCalls===1&&activated')
            await page.keyboard.press('Alt+1')
            assert await page.evaluate('permissionCalls') == 1
            await page.evaluate("resolvePermission('denied')")
            await expect(page.locator('#team-access')).to_be_visible()
            await pressed(page, 'team-tab')
            await expect(page.locator('#restore-team')).to_be_focused()
            assert await page.locator('.account-row').count() == 0
            ok('Team click requests native permission within the mouse gesture, blocks duplicate navigation and keeps denial on the intended file')

            await page.evaluate("()=>{FileSystemFileHandle.prototype.requestPermission=async()=>{permissionCalls++;window.activated=navigator.userActivation.isActive;permissionState='granted';return 'granted';};}")
            await page.locator('#team-tab').click()
            await expect(page.locator('#detail-title')).to_have_text(TEAM['tenancy'])
            await expect(page.locator('#search')).to_be_focused()
            assert await page.evaluate('permissionCalls===2&&activated')
            ok('clicking Team file again retries denied access without selecting the file again or opening settings')

            await page.locator('#lock-vault').click()
            await expect(page.locator('#vault-form')).to_be_visible()
            await pressed(page, 'team-tab')
            await page.locator('#vault-password').fill(PASSWORD)
            await page.locator('#vault-unlock').click()
            await expect(page.locator('#detail-title')).to_have_text(TEAM['tenancy'])
            await expect(page.locator('#search')).to_be_focused()
            ok('click navigation respects vault locking and returns to search after explicit password unlock')

            await page.keyboard.press('Alt+1')
            await pressed(page, 'accounts-tab')
            await page.keyboard.press('Alt+2')
            await expect(page.locator('#detail-title')).to_have_text(TEAM['tenancy'])
            await pressed(page, 'team-tab')
            ok('Alt+1 and Alt+2 remain available alongside the mouse controls')

            for mode in ['dark', 'light']:
                await page.evaluate("async(mode)=>{await(await import('./lib/appearance.js')).appearancePatch('file',{mode});}", mode)
                await page.locator('#refresh').click()
                await expect(page.locator('#theme-mode')).to_have_value(mode)
                assert not await page.evaluate('document.documentElement.scrollWidth>innerWidth')
                await page.screenshot(path=str(shots / f'02-team-{mode}-780.png'))
            await page.goto(origin + '/options.html')
            await page.set_viewport_size({'width': 390, 'height': 844})
            await expect(page.locator('#team-tab')).to_be_visible()
            await pressed(page, 'team-tab')
            assert not await page.evaluate('document.documentElement.scrollWidth>innerWidth')
            await page.screenshot(path=str(shots / '03-team-390.png'))
            await page.locator('#accounts-tab').click()
            await expect(page.locator('#vault-form')).to_be_visible()
            await pressed(page, 'accounts-tab')
            ok('all three buttons remain visible and clickable at780px in both themes and390px options without page overflow')
            assert not errors, errors
            assert not requests, requests
            ok('mouse navigation has no page errors or HTTPS requests')
            await context.close()
    (WORK / 'source-click-report.json').write_text(json.dumps({
        'count': len(checks), 'checks': checks,
        'scope': 'Disposable official Linux Brave, synthetic encrypted vaults/OPFS and native DOM mouse/keyboard; permission APIs are controlled fixtures. No customer OCI, Windows or Android hardware.'
    }, ensure_ascii=False, indent=2) + '\n')
    print('CHECKS', len(checks))


if __name__ == '__main__':
    asyncio.run(main())
