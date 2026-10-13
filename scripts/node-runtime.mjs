export function assertSupportedNode(version = process.versions.node) {
  const major = Number(version.split('.')[0]);
  if (major !== 24 && major !== 26) {
    throw new Error(`Node ${version} is unsupported. Use Node 24 (.nvmrc/CI) or Node 26, then rerun with that runtime. Shell wrappers must not force Node 20.`);
  }
}
