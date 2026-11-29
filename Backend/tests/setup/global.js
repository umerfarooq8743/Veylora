const fs = require('fs');
const path = require('path');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

/**
 * Starts an isolated in-memory MongoDB replica set for the whole test run.
 * Uses a locally installed mongod when MONGOMS_SYSTEM_BINARY is set or a known Windows
 * install exists; otherwise mongodb-memory-server downloads a binary (CI).
 */
const KNOWN_BINARIES = ['C:/Program Files/MongoDB/Server/8.0/bin/mongod.exe', 'C:/Program Files/MongoDB/Server/7.0/bin/mongod.exe'];

module.exports = async function globalSetup({ provide }) {
  if (!process.env.MONGOMS_SYSTEM_BINARY) {
    const local = KNOWN_BINARIES.find((candidate) => fs.existsSync(candidate));
    if (local) process.env.MONGOMS_SYSTEM_BINARY = local;
  }
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ launchTimeout: 60_000 }]
  });
  const uri = replSet.getUri();
  provide('mongoUri', uri);
  fs.writeFileSync(path.join(__dirname, '.mongo-uri'), uri);

  return async function globalTeardown() {
    await replSet.stop();
    fs.rmSync(path.join(__dirname, '.mongo-uri'), { force: true });
  };
};
