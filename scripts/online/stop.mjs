// A reason to stop the build, in words that are safe to print. Anything else that is thrown
// may carry an address or a password, so prepare.mjs never prints it.
export class Stop extends Error {
  // True once the practice database has been changed, so nobody is told that nothing happened.
  partWay = false;
}
