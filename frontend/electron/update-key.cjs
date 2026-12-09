"use strict";
// The release key's public half (Ed25519): updates must be signed with its private half, kept on the computer that builds releases
// (~/.cb-studio/release-key.pem, never in the repository or on the server). See electron/updater.cjs and tools/desktop/release.cjs.
module.exports = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAkdbC793Id/yEdp8GfSq+mMLC99177TM92QPK/ilRmbM=
-----END PUBLIC KEY-----
`;
