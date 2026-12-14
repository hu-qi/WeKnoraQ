#!/usr/bin/env bash
# 鸿蒙 HAP 签名 + 真机安装。
#
# 用法：
#   scripts/sign-harmony.sh                    # 自动取第一台已连接设备
#   scripts/sign-harmony.sh --device <UDID> --hap <path.hap>
#   scripts/sign-harmony.sh --sign-only        # 只签名不安装
#
# 前提：
#   - DevEco Studio 已安装（提供 hdc 与 hap-sign-tool.jar）
#   - HAP 已由 scripts/build-harmony.sh 构建（未签名）
#
# 重要：本脚本使用 OpenHarmony 官方测试 keystore（OpenHarmony.p12，密码 123456）。
# 实测在 HarmonyOS 商用手机会上安装失败：
#   code 9568257 / fail to verify pkcs7 file
#   hilog: GetCertChains from pkcs7 failed
# 因为商用设备只信任 Huawei CA 签发的证书链。要装真机，请改用 DevEco 的
# 「自动生成签名」（登录华为开发者账号 → Project Structure → Signing Configs），
# 它会按设备 UDID 申请 Huawei 证书；随后仍可用本脚本的 --hap 参数指向签名后的包。
#
# 本脚本仍然有价值：它把 profile 生成、证书链拼接、签名自检、安装四步固化，
# 换成华为签发的证书与 profile 后可直接复用。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEVECO="${DEVECO_HOME:-/Applications/DevEco-Studio.app/Contents}"
LIB="$DEVECO/sdk/default/openharmony/toolchains/lib"
HDC="$DEVECO/sdk/default/openharmony/toolchains/hdc"
mkdir -p "$ROOT/.harmony-sign"
WORK="$ROOT/.harmony-sign"

DEVICE=""
HAP="$ROOT/harmony/entry/build/default/outputs/default/entry-default-unsigned.hap"
BUNDLE="com.weknoraq.app"
SIGN_ONLY=0
STORE_PWD="${OHOS_STORE_PWD:-123456}"

while [ $# -gt 0 ]; do
  case "$1" in
    --device) DEVICE="${2:-}"; shift 2 ;;
    --hap) HAP="${2:-}"; shift 2 ;;
    --bundle) BUNDLE="${2:-}"; shift 2 ;;
    --sign-only) SIGN_ONLY=1; shift ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
done

[ -f "$LIB/hap-sign-tool.jar" ] || { echo "找不到 hap-sign-tool.jar（$LIB）" >&2; exit 1; }
[ -f "$HAP" ] || { echo "找不到 HAP：$HAP（先跑 scripts/build-harmony.sh）" >&2; exit 1; }

if [ -z "$DEVICE" ]; then
  DEVICE="$("$HDC" list targets 2>/dev/null | head -1 | tr -d '\r')"
fi
if [ -z "$DEVICE" ] && [ "$SIGN_ONLY" -eq 0 ]; then
  echo "没有已连接的鸿蒙设备（hdc list targets 为空）；可加 --sign-only 只签名" >&2
  exit 1
fi

UDID=""
if [ -n "$DEVICE" ]; then
  UDID="$("$HDC" -t "$DEVICE" shell bm get -u 2>/dev/null | tr -d '\r' | grep -E '^[0-9A-Fa-f]{32,}$' | head -1 || true)"
fi
echo "设备：${DEVICE:-（无）}  UDID：${UDID:-（未取到）}"
echo "HAP：$HAP"
echo "bundleName：$BUNDLE"

echo '== 1/4 生成 debug profile（绑定设备 UDID） =='
node -e "
const fs=require('fs');
const tpl=JSON.parse(fs.readFileSync('$LIB/UnsgnedDebugProfileTemplate.json','utf8'));
const now=Math.floor(Date.now()/1000);
tpl.validity={ 'not-before': now-3600, 'not-after': now+365*24*3600 };
tpl['bundle-info']['bundle-name']='$BUNDLE';
tpl['debug-info']['device-ids']=[ '$UDID' ].filter(Boolean);
tpl['debug-info']['device-id-type']='udid';
fs.writeFileSync('$WORK/profile.json', JSON.stringify(tpl,null,2));
console.log('  profile.json 已生成（type:'+tpl.type+'，valid 1 year）');
"

echo '== 2/4 签 profile =='
java -jar "$LIB/hap-sign-tool.jar" sign-profile \
  -keyAlias "openharmony application profile debug" -signAlg "SHA256withECDSA" -mode "localSign" \
  -profileCertFile "$LIB/OpenHarmonyProfileDebug.pem" -inFile "$WORK/profile.json" \
  -keystoreFile "$LIB/OpenHarmony.p12" -outFile "$WORK/weknoraq.p7b" \
  -keyPwd "$STORE_PWD" -keystorePwd "$STORE_PWD" 2>&1 | grep -E 'success|fail|error' || true

echo '== 3/4 组装证书链并签 HAP =='
# 注意：必须用 profile 里 CA 签发的叶子证书，keystore 自带的同名证书是自签的，链校验会失败。
node -e "
const fs=require('fs');
const p=JSON.parse(fs.readFileSync('$WORK/profile.json','utf8'));
fs.writeFileSync('$WORK/leaf.pem', p['bundle-info']['development-certificate']);
"
for pair in "ca:openharmony application ca" "root:openharmony application root ca"; do
  name="${pair%%:*}"; alias="${pair#*:}"
  keytool -exportcert -alias "$alias" -keystore "$LIB/OpenHarmony.p12" -storepass "$STORE_PWD" -rfc 2>/dev/null > "$WORK/$name.pem"
done
cat "$WORK/leaf.pem" "$WORK/ca.pem" "$WORK/root.pem" > "$WORK/app-chain.cer"

java -jar "$LIB/hap-sign-tool.jar" sign-app \
  -keyAlias "openharmony application release" -signAlg "SHA256withECDSA" -mode "localSign" \
  -appCertFile "$WORK/app-chain.cer" -profileFile "$WORK/weknoraq.p7b" -inFile "$HAP" \
  -keystoreFile "$LIB/OpenHarmony.p12" -outFile "$WORK/weknoraq-signed.hap" \
  -keyPwd "$STORE_PWD" -keystorePwd "$STORE_PWD" 2>&1 | grep -E 'success|fail|error' || true

echo '== 4/4 自检 + 安装 =='
java -jar "$LIB/hap-sign-tool.jar" verify-app -inFile "$WORK/weknoraq-signed.hap" \
  -outCertChain "$WORK/verify-chain.cer" -outProfile "$WORK/verify.p7b" 2>&1 | grep -iE 'verify.*success|fail' || true

if [ "$SIGN_ONLY" -eq 1 ]; then
  echo "已签名：$WORK/weknoraq-signed.hap（未安装）"
  exit 0
fi

"$HDC" -t "$DEVICE" install -r "$WORK/weknoraq-signed.hap" 2>&1 | tail -3
echo
echo "若报 9568257 / fail to verify pkcs7，说明设备不信任 OpenHarmony 测试证书："
echo "  用 DevEco 登录华为账号 → Project Structure → Signing Configs → 自动生成签名，"
echo "  再用 --hap 指向 Huawei 证书签出的 HAP 重跑本脚本。"
