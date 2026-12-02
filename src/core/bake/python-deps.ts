// SPDX-FileCopyrightText: Copyright (C) 2026 unlucio and the Bespok3d contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CommandRunner } from './runner.js'
import { runOrThrow } from './runner.js'

// Class 2 (ADR-0036): bake a plugin's Python deps for the PRINTER's platform (aarch64, glibc/manylinux,
// CPython 3.11), never the build runner's, so the printer never runs pip. Presence-driven, not a
// manifest bake entry: ADR-0036 fixes the declaration as a plain requirements FILE. requirements.txt ->
// wheels for the plugin's own venv (installed offline on device); klipper_requirements.txt -> unpacked
// packages for a Klipper/Moonraker extra symlinked into the system site-packages. Reproduces
// scripts/bake-deps.sh, whose --only-binary=:all: makes the bake FAIL LOUDLY when a dep in the closure
// has no aarch64 wheel, rather than ship a broken .b3 to the printer.
// manylinux2014 (glibc 2.17) is the floor every printer meets. The plugin's own venv also accepts
// manylinux_2_28, for a dep whose aarch64 cp311 wheels exist only for it (python-gphoto2). pip ranks a
// release by version first and uses platform order only to break a tie, so a dep can move to a newer
// 2_28-only release on the next build: fine on the U1 (glibc 2.38), and on an older-glibc printer the
// venv install is refused cleanly. A Klipper extra stays 2014 only: it is linked into the system
// site-packages, where a wheel too new for the printer breaks Klipper instead of being refused.
const VENV_PLATFORMS = ['manylinux2014_aarch64', 'manylinux_2_28_aarch64']
const SYSTEM_SITE_PLATFORMS = ['manylinux2014_aarch64']
const TARGET_PYTHON = '3.11'
const TARGET_IMPL = 'cp'

// The class-2 contract, declared once here and shared with the refuse-to-pack gate (assert-baked.ts):
// a root declaration FILE and the payload dir its baked output lands in. This baker WRITES the payload
// dir; the gate CHECKS the same dir is non-empty. Declaring the pair once keeps the two sides from
// drifting on where a wheel / unpacked package must be.
export const REQUIREMENTS_DECLARATION = 'requirements.txt'
export const WHEELS_PAYLOAD_DIR = join('files', 'wheels')
export const KLIPPER_REQUIREMENTS_DECLARATION = 'klipper_requirements.txt'
export const SITE_PACKAGES_PAYLOAD_DIR = join('files', 'site-packages')

export const PYTHON_DEP_ARTIFACTS: ReadonlyArray<{ declaration: string; payloadDir: string }> = [
  { declaration: REQUIREMENTS_DECLARATION, payloadDir: WHEELS_PAYLOAD_DIR },
  { declaration: KLIPPER_REQUIREMENTS_DECLARATION, payloadDir: SITE_PACKAGES_PAYLOAD_DIR },
]

export function bakePythonDeps(pluginDir: string, runner: CommandRunner): void {
  bakeWheels(pluginDir, runner)
  bakeSitePackages(pluginDir, runner)
}

function bakeWheels(pluginDir: string, runner: CommandRunner): void {
  const requirements = join(pluginDir, REQUIREMENTS_DECLARATION)
  if (!existsSync(requirements)) return
  const wheels = resetPayloadDir(join(pluginDir, WHEELS_PAYLOAD_DIR))
  downloadWheels(requirements, wheels, VENV_PLATFORMS, runner)
}

function bakeSitePackages(pluginDir: string, runner: CommandRunner): void {
  const requirements = join(pluginDir, KLIPPER_REQUIREMENTS_DECLARATION)
  if (!existsSync(requirements)) return
  const sitePackages = resetPayloadDir(join(pluginDir, SITE_PACKAGES_PAYLOAD_DIR))
  const wheelDir = mkdtempSync(join(tmpdir(), 'b3-wheels-'))
  downloadWheels(requirements, wheelDir, SYSTEM_SITE_PLATFORMS, runner)
  wheelsIn(wheelDir).forEach((wheel) => unzipWheel(wheel, sitePackages, runner))
}

// Empty the payload dir before repopulating so the baked set is exactly what the current requirements
// resolve to. Without this, a stale wheel from an earlier build (a dep that has since floated to a newer
// version) survives beside the new one, and the printer's offline pip refuses two versions of one package.
function resetPayloadDir(payloadDir: string): string {
  rmSync(payloadDir, { recursive: true, force: true })
  mkdirSync(payloadDir, { recursive: true })
  return payloadDir
}

function downloadWheels(requirements: string, dest: string, platforms: string[], runner: CommandRunner): void {
  runOrThrow(
    runner,
    {
      command: 'python3',
      args: [
        '-m', 'pip', 'download', '-r', requirements, '-d', dest,
        '--only-binary=:all:',
        ...platforms.flatMap((platform) => ['--platform', platform]),
        '--python-version', TARGET_PYTHON,
        '--implementation', TARGET_IMPL,
        '--abi', 'cp311', '--abi', 'abi3', '--abi', 'none',
      ],
    },
    `pip download ${requirements}`,
  )
}

function wheelsIn(dir: string): string[] {
  return readdirSync(dir).filter((name) => name.endsWith('.whl')).map((name) => join(dir, name))
}

function unzipWheel(wheel: string, dest: string, runner: CommandRunner): void {
  runOrThrow(runner, { command: 'python3', args: ['-m', 'zipfile', '-e', wheel, dest] }, `unzip wheel ${wheel}`)
}
