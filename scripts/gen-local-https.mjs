import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

const rootDir = process.cwd();
const certsDir = path.join(rootDir, "certs");
const publicDir = path.join(rootDir, "public");

function findOpenSsl() {
  const candidates = [
    process.env.OPENSSL_BIN,
    "C:\\Program Files\\Git\\usr\\bin\\openssl.exe",
    "C:\\Program Files (x86)\\Git\\usr\\bin\\openssl.exe",
    "openssl",
  ].filter(Boolean);

  for (const bin of candidates) {
    try {
      execFileSync(bin, ["version"], { stdio: "ignore" });
      return bin;
    } catch {}
  }
  throw new Error("Không tìm thấy openssl. Hãy cài Git for Windows hoặc OpenSSL.");
}

function getLanIps() {
  const interfaces = os.networkInterfaces();
  const virtualKeywords = ["warp", "virtual", "pseudo", "wsl", "vethernet", "docker", "hyper-v", "vmware", "vbox", "tailscale", "radmin", "loopback"];
  const ips = new Set(["127.0.0.1"]);

  for (const name of Object.keys(interfaces)) {
    const lower = name.toLowerCase();
    if (virtualKeywords.some((k) => lower.includes(k))) continue;
    for (const iface of interfaces[name] || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        ips.add(iface.address);
      }
    }
  }
  return Array.from(ips);
}

const openssl = findOpenSsl();
fs.mkdirSync(certsDir, { recursive: true });
fs.mkdirSync(publicDir, { recursive: true });

const caKey = path.join(certsDir, "vlu-local-ca-key.pem");
const caCert = path.join(certsDir, "vlu-local-ca.pem");
const caExt = path.join(certsDir, "ca.ext");
const serverKey = path.join(certsDir, "localhost-key.pem");
const serverCsr = path.join(certsDir, "localhost.csr");
const serverCert = path.join(certsDir, "localhost.pem");
const serverExt = path.join(certsDir, "server.ext");
const publicCaCrt = path.join(publicDir, "vlu-local-ca.crt");

// 1. Tạo Root CA cục bộ (giữ nguyên nếu đã có để iPhone không phải cài lại)
if (!fs.existsSync(caKey) || !fs.existsSync(caCert)) {
  fs.writeFileSync(
    caExt,
    [
      "[req]",
      "distinguished_name=dn",
      "x509_extensions=v3_ca",
      "prompt=no",
      "[dn]",
      "CN=VLU Lab Local CA",
      "O=Van Lang University FIT",
      "[v3_ca]",
      "basicConstraints=critical,CA:TRUE",
      "keyUsage=critical,keyCertSign,cRLSign",
      "subjectKeyIdentifier=hash",
    ].join("\n")
  );
  execFileSync(openssl, [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "3650",
    "-keyout",
    caKey,
    "-out",
    caCert,
    "-config",
    caExt,
  ], { stdio: "inherit" });
}

// 2. Tạo server cert cho localhost + tất cả IP LAN hiện tại (<= 365 ngày theo chuẩn Apple iOS)
const ips = getLanIps();
const sanEntries = ["DNS:localhost", ...ips.map((ip) => `IP:${ip}`)].join(",");

fs.writeFileSync(
  serverExt,
  [
    "basicConstraints=CA:FALSE",
    "keyUsage=critical,digitalSignature,keyEncipherment",
    "extendedKeyUsage=serverAuth",
    `subjectAltName=${sanEntries}`,
  ].join("\n")
);

execFileSync(openssl, [
  "req",
  "-newkey",
  "rsa:2048",
  "-nodes",
  "-keyout",
  serverKey,
  "-out",
  serverCsr,
  "-subj",
  "/CN=localhost/O=VLU Lab Local",
], { stdio: "inherit" });

execFileSync(openssl, [
  "x509",
  "-req",
  "-in",
  serverCsr,
  "-CA",
  caCert,
  "-CAkey",
  caKey,
  "-CAcreateserial",
  "-out",
  serverCert,
  "-days",
  "365",
  "-sha256",
  "-extfile",
  serverExt,
], { stdio: "inherit" });

// Xuất file .crt (DER) vào public/ để iPhone tải về cài cấu hình 1 chạm
execFileSync(openssl, ["x509", "-in", caCert, "-outform", "DER", "-out", publicCaCrt], {
  stdio: "inherit",
});

console.log("\n✅ Đã tạo chứng chỉ HTTPS nội bộ cho:", ips.join(", "));
console.log("   CA profile cho iPhone:", publicCaCrt);
