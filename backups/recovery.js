'use strict';
// Only used by a project owner's staged recovery build and their local CLI.
// The master key stays in the deployment. One snapshot is encrypted again
// for an ephemeral recipient key generated on the recovery computer.
const crypto = require('node:crypto');
const {masterKey, read, pathFor, seal, open, writeOptions} = require('./cloud');
const {verify} = require('./sqlite');

function destination(recipient) {
  const id = crypto.createHash('sha256').update(recipient).digest('hex');
  return 'margdarshak/recovery/v1/' + id + '.mgrestore';
}

function generateRecipient() {
  const {privateKey, publicKey} = crypto.generateKeyPairSync('rsa', {modulusLength:3072});
  return {privateKey, recipient:publicKey.export({type:'spki', format:'der'}).toString('base64url')};
}

async function stage(store, day, recipient, key = masterKey()) {
  const pub = crypto.createPublicKey({key:Buffer.from(recipient,'base64url'), format:'der', type:'spki'});
  if (pub.asymmetricKeyType !== 'rsa' || pub.asymmetricKeyDetails.modulusLength !== 3072) throw Error('Bad recipient');
  const path = pathFor(day);
  const raw = open(await read(store,path), key, path);
  verify(raw);
  const oneTime = crypto.randomBytes(32);
  const envelope = crypto.publicEncrypt({key:pub, oaepHash:'sha256'}, oneTime);
  const output = Buffer.concat([envelope, seal(raw, oneTime, path)]);
  await store.put(destination(recipient), output, writeOptions);
}

async function receive(store, day, {privateKey, recipient}) {
  const path = destination(recipient);
  const wrapped = await read(store,path);
  const key = crypto.privateDecrypt({key:privateKey, oaepHash:'sha256'}, wrapped.subarray(0,384));
  const data = open(wrapped.subarray(384), key, pathFor(day));
  const tables = verify(data);
  await store.del(path);
  return {data, tables};
}

module.exports = {generateRecipient, stage, receive};
