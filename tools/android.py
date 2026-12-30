"""Build a local universal APK. Keep the signing key outside the checkout."""
import shutil,os,sys,subprocess,tempfile,zipfile
from pathlib import Path

root=Path(__file__).resolve().parents[1]
platform,tools,key=[Path(s).resolve() for s in sys.argv[1:]]
assert key.is_file() and not key.is_relative_to(root)
assert os.environ.get("GMN_SIGN_PASS")
jar=platform/"android.jar"
output=root/"dist/GMN-Panel.apk"
output.parent.mkdir(exist_ok=True)
def run(*args):
    subprocess.run(args,check=True)
def java_tool(name,*args):
    run("java","-cp",tools/"lib"/"d8.jar","com.android.tools.r8."+name,*args)
def sign(*args):
    run("java","-jar",tools/"lib/apksigner.jar",*args)
def exe(name):
    return tools/(name+(".exe" if os.name=="nt" else ""))
with tempfile.TemporaryDirectory() as tmp:
    build=Path(tmp)
    apk=build/"base.apk"
    shutil.copy(root/"android/AndroidManifest.xml",build)
    shutil.copytree(root/"web",build/"assets")
    icons = build / "res/mipmap-nodpi"
    icons.mkdir(parents=True)
    shutil.copy(root/"packaging/panel.png", icons)
    compiled = build/"resources.zip"
    run(exe("aapt2"),"compile","--dir",build/"res","-o",compiled)
    run(exe("aapt2"),"link","-o",apk,"-I",jar,"--manifest",build/"AndroidManifest.xml","-A",build/"assets",compiled)
    run("javac","--release","8","-classpath",jar,"-d",build,root/"android/Main.java",root/"android/PanelOrigin.java")
    java_tool("D8","--lib",jar,"--min-api","26","--output",build,*build.rglob("*.class"))
    with zipfile.ZipFile(apk,"a") as z:
        z.write(build/"classes.dex","classes.dex")
    run(exe("zipalign"),"-f","4",apk,build/"aligned.apk")
    sign("sign","--ks",key,"--ks-pass","env:GMN_SIGN_PASS","--out",output,build/"aligned.apk")
    sign("verify","--verbose",output)
