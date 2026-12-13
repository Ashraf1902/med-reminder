import { Inject, Injectable, Logger } from "@nestjs/common";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ENV, type Env } from "../config/env.js";

const SAFE_KEY = /^[A-Za-z0-9_-]+\.jpg$/;

/** Stores private scan photos on local disk; the database only holds the key. */
@Injectable()
export class ScanImageStore {
  private readonly logger = new Logger(ScanImageStore.name);
  private readonly root: string;

  constructor(@Inject(ENV) env: Env) {
    this.root = resolve(env.SCAN_STORAGE_DIR);
  }

  private pathFor(key: string): string {
    if (!SAFE_KEY.test(key)) {
      throw new Error("Unsafe scan image key");
    }
    return join(this.root, key);
  }

  async save(key: string, data: Buffer): Promise<void> {
    await mkdir(this.root, { recursive: true });
    await writeFile(this.pathFor(key), data, { mode: 0o600 });
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathFor(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw error;
    }
  }

  async remove(key: string): Promise<void> {
    try {
      await unlink(this.pathFor(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return;
      }
      // Never log the key or any request data.
      this.logger.warn("scan image cleanup failed");
    }
  }
}
