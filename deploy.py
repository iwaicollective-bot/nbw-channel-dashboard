import os, subprocess, sys, tarfile

# トークンは環境変数から取得(平文でここに書かないこと — 役員室/01_運用ルール.md)
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN")
if not TOKEN:
    print("❌ 環境変数 CLOUDFLARE_API_TOKEN を設定してください")
    print('   例: export CLOUDFLARE_API_TOKEN="cfut_..."')
    sys.exit(1)

DIR = os.path.dirname(os.path.abspath(__file__))
NODE_DIR = "/tmp/node-v20.15.0-darwin-arm64"
NODE_BIN = f"{NODE_DIR}/bin"
NODE_URL = "https://nodejs.org/dist/v20.15.0/node-v20.15.0-darwin-arm64.tar.gz"

if not os.path.isfile(f"{NODE_BIN}/npx"):
    print("📥 Node.js をダウンロード中...")
    from urllib import request as req
    req.urlretrieve(NODE_URL, "/tmp/node.tar.gz")
    with tarfile.open("/tmp/node.tar.gz", "r:gz") as tar:
        tar.extractall("/tmp")
    os.remove("/tmp/node.tar.gz")

env = os.environ.copy()
env["CLOUDFLARE_API_TOKEN"] = TOKEN
env["PATH"] = NODE_BIN + ":" + env.get("PATH", "")

print("🚀 Cloudflare Pages にデプロイ中...")
r = subprocess.run(
    ["npx", "wrangler@3", "pages", "deploy", ".",
     "--project-name=nbw-channel-dashboard", "--branch=main",
     "--commit-message=manual deploy"],
    cwd=DIR, env=env, capture_output=True, text=True, input="y\n")

if r.returncode == 0:
    print("✅ デプロイ完了: https://nbw-channel-dashboard.pages.dev")
else:
    print("❌ エラー:")
    print(r.stdout[-2000:] if r.stdout else "")
    print(r.stderr[-2000:] if r.stderr else "")
    sys.exit(1)
