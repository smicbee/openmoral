import { chromium } from 'playwright';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// PW_CHROME=/path/to/chrome overrides the browser; otherwise Playwright's default Chromium is used.
export const exe = process.env.PW_CHROME || undefined;
export const launch = () => chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
