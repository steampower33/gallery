"""읽어주기 오디오를 만드는 데 필요한 것을 .tts/ 에 받아 둔다 (한 번만 실행).

    npm run audio:setup

.tts/supertonic/         Supertonic 예제 코드 (MIT)
.tts/supertonic/assets/  Supertonic 3 모델과 목소리 (OpenRAIL-M, 약 380MB)
.tts/venv/               모델을 돌릴 파이썬 가상 환경

.tts/ 는 git 에 올리지 않는다. 이미 받은 것은 건너뛰므로 다시 실행해도 된다.
"""

import subprocess
import sys
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / ".tts"
REPO = ROOT / "supertonic"
ASSETS = REPO / "assets"
VENV = ROOT / "venv"

# 개발이 끝나 보관된 저장소라서 내용이 바뀌지는 않지만, 받은 것이 같다는 것을 보장하려고 커밋을 고정한다.
CODE_URL = "https://github.com/supertone-oss-archive/supertonic.git"
CODE_COMMIT = "1e9799e964ea4c0dad7cde993b65c3c813a7b373"
MODEL_REPO = "supertone-oss-archive/supertonic-3"
MODEL_REVISION = "aafc6e32416a594460b32413efc49d7fe4ce6d46"

PACKAGES = ["onnxruntime==1.23.1", "numpy>=1.26", "soundfile>=0.13", "huggingface_hub"]


def run(*args: str | Path) -> None:
    print(">", " ".join(str(a) for a in args), flush=True)
    subprocess.run([str(a) for a in args], check=True)


def venv_bin(name: str) -> Path:
    return VENV / ("Scripts" if sys.platform == "win32" else "bin") / (name + (".exe" if sys.platform == "win32" else ""))


def main() -> None:
    ROOT.mkdir(exist_ok=True)

    if not (REPO / "py" / "helper.py").exists():
        run("git", "clone", CODE_URL, REPO)
    run("git", "-C", REPO, "checkout", "--quiet", CODE_COMMIT)

    if not venv_bin("python").exists():
        print("> 가상 환경 만들기", flush=True)
        venv.create(VENV, with_pip=True)
    run(venv_bin("python"), "-m", "pip", "install", "--quiet", "--disable-pip-version-check", *PACKAGES)

    if not (ASSETS / "onnx" / "vocoder.onnx").exists():
        run(venv_bin("hf"), "download", MODEL_REPO, "--revision", MODEL_REVISION, "--local-dir", ASSETS)

    print("\n준비 끝. 오디오는 `npm run audio` 로 만든다.")


if __name__ == "__main__":
    main()
