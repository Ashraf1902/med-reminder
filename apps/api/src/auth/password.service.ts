import argon2 from "argon2";
import { Injectable } from "@nestjs/common";

/**
 * OWASP-recommended argon2id parameters (19 MiB, 2 iterations, 1 lane).
 * Revisit when the OWASP cheat sheet changes.
 */
const HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | undefined;

  async hash(password: string): Promise<string> {
    return argon2.hash(password, HASH_OPTIONS);
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  /**
   * Verifies against a throwaway hash so that a login for an unknown email costs
   * roughly the same time as one for a known email.
   */
  async verifyDummy(password: string): Promise<boolean> {
    this.dummyHash ??= this.hash("dummy-password-for-timing-equalisation");
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
