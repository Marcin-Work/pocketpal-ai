package com.pocketpal

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.pocketpal.specs.NativeVaultAccessSpec

/**
 * iOS keeps the security-scoped bookmark. Android has no equivalent folder
 * grant in this milestone, so every call fails closed.
 */
@ReactModule(name = NativeVaultAccessSpec.NAME)
class VaultAccessModule(reactContext: ReactApplicationContext) :
    NativeVaultAccessSpec(reactContext) {

  override fun getName(): String = NativeVaultAccessSpec.NAME

  override fun pickFolder(promise: Promise) {
    promise.reject("unsupported", "Choosing a vault folder is available on iOS.")
  }

  override fun resolveBookmark(bookmark: String, promise: Promise) {
    promise.reject("unsupported", "Choosing a vault folder is available on iOS.")
  }

  override fun stopAccess() {}

  override fun listDir(path: String, promise: Promise) {
    promise.reject("unsupported", "Choosing a vault folder is available on iOS.")
  }

  override fun readFile(path: String, maxBytes: Double, promise: Promise) {
    promise.reject("unsupported", "Choosing a vault folder is available on iOS.")
  }

  override fun writeFile(path: String, contents: String, promise: Promise) {
    promise.reject("unsupported", "Choosing a vault folder is available on iOS.")
  }

  override fun removeFile(path: String, promise: Promise) {
    promise.reject("unsupported", "Choosing a vault folder is available on iOS.")
  }

  override fun makeDir(path: String, promise: Promise) {
    promise.reject("unsupported", "Choosing a vault folder is available on iOS.")
  }

  override fun renamePath(from: String, to: String, promise: Promise) {
    promise.reject("unsupported", "Choosing a vault folder is available on iOS.")
  }
}
