import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ArticleFormatError } from "./errors.js";

export function packageRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..");
}

/** 项目根目录。cli 在 apps/cli，文稿在 collections/。 */
export function workspaceRoot(): string {
  return join(packageRoot(), "..", "..");
}

/** 给本机 HTTP 接口用：只允许读仓库里的文件。命令行由用户自己指定路径，不走这里。 */
export function resolveWorkspaceFile(input: string): string {
  const root = workspaceRoot();
  const resolved = resolve(root, input);
  const rel = relative(root, resolved);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    throw new ArticleFormatError(`只能读取项目目录里的文件：${root}`);
  }
  const name = basename(resolved);
  if (name === ".env" || name.startsWith(".env.")) {
    throw new ArticleFormatError("不能读取环境变量文件。");
  }
  return resolved;
}
