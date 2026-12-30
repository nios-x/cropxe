// Puts the installer where the download button of the website expects it
import { copyFileSync, readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync(new URL('src-tauri/tauri.conf.json', import.meta.url), 'utf8'))
copyFileSync(
  new URL(`src-tauri/target/release/bundle/nsis/Cropxe_${version}_x64-setup.exe`, import.meta.url),
  new URL('../frontend/public/Cropxe-Setup.exe', import.meta.url),
)
