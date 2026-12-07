#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static const NSUInteger kMaxReadBytes = 2000000;

static NSString *NormalizePath(NSString *path) {
  if (path.length == 0) {
    return @"";
  }
  return [path stringByStandardizingPath];
}

// Second line of defence behind the JS confinement checks. Rejects `..`,
// prefix tricks (`/vault` vs `/vault-evil`), dot entries, and symlinks that
// resolve outside the folder the user picked.
static BOOL IsInsideRoot(NSString *root, NSString *candidate) {
  if (root.length == 0 || candidate.length == 0) {
    return NO;
  }
  NSString *rootN = NormalizePath(root);
  NSString *candN = NormalizePath(candidate);
  if (rootN.length == 0 || candN.length == 0) {
    return NO;
  }
  if (![candN isEqualToString:rootN]) {
    NSString *prefix = [rootN hasSuffix:@"/"] ? rootN : [rootN stringByAppendingString:@"/"];
    if (![candN hasPrefix:prefix]) {
      return NO;
    }
    NSString *rest = [candN substringFromIndex:prefix.length];
    for (NSString *part in [rest pathComponents]) {
      if (part.length == 0 || [part isEqualToString:@"/"]) {
        continue;
      }
      if ([part hasPrefix:@"."] &&
          ![part isEqualToString:@".trash"] &&
          ![part isEqualToString:@".obsidian"]) {
        return NO;
      }
    }
  }
  return YES;
}

static BOOL IsSymlink(NSString *path) {
  NSNumber *isLink = nil;
  NSURL *url = [NSURL fileURLWithPath:path];
  [url getResourceValue:&isLink forKey:NSURLIsSymbolicLinkKey error:nil];
  return isLink.boolValue;
}

// Decode the whole buffer when it is valid UTF-8, including a note that
// ends on a multibyte character. Only a read that stopped mid-character
// drops the unfinished tail (at most 3 bytes).
static NSString *UTF8Prefix(NSData *data) {
  if (data == nil || data.length == 0) {
    return @"";
  }
  NSString *whole = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  if (whole != nil) {
    return whole;
  }
  NSUInteger maxDrop = MIN((NSUInteger)3, data.length);
  for (NSUInteger drop = 1; drop <= maxDrop; drop++) {
    NSData *prefix = [data subdataWithRange:NSMakeRange(0, data.length - drop)];
    NSString *text = [[NSString alloc] initWithData:prefix encoding:NSUTF8StringEncoding];
    if (text != nil) {
      return text;
    }
  }
  return nil;
}

// Walk the path as the caller spelled it. A symlink in any component,
// including a directory above the file, is rejected. Standardizing the
// whole path first would follow that link and hide it.
static BOOL HasSymlinkComponent(NSString *root, NSString *candidate) {
  if (root.length == 0 || candidate.length == 0) {
    return YES;
  }
  NSString *rootN = [root hasSuffix:@"/"] ? [root substringToIndex:root.length - 1] : root;
  if ([candidate isEqualToString:rootN]) {
    return NO;
  }
  NSString *prefix = [rootN stringByAppendingString:@"/"];
  if (![candidate hasPrefix:prefix]) {
    return YES;
  }
  NSString *current = rootN;
  for (NSString *part in [[candidate substringFromIndex:prefix.length] pathComponents]) {
    if (part.length == 0 || [part isEqualToString:@"/"]) {
      continue;
    }
    current = [current stringByAppendingPathComponent:part];
    if (IsSymlink(current)) {
      return YES;
    }
  }
  return NO;
}

static NSString *RelativePath(NSString *root, NSString *candidate) {
  NSString *rootN = [root hasSuffix:@"/"] ? [root substringToIndex:root.length - 1] : root;
  if ([candidate isEqualToString:rootN]) {
    return @"";
  }
  NSString *prefix = [rootN stringByAppendingString:@"/"];
  if (![candidate hasPrefix:prefix]) {
    return @"";
  }
  return [candidate substringFromIndex:prefix.length];
}

static BOOL IsObsidianConfig(NSString *relative) {
  return [relative isEqualToString:@".obsidian/daily-notes.json"] ||
    [relative isEqualToString:@".obsidian/templates.json"];
}

static BOOL PathAllowed(NSString *root, NSString *path, NSString *mode) {
  if (HasSymlinkComponent(root, path) || !IsInsideRoot(root, path)) {
    return NO;
  }
  NSString *relative = RelativePath(root, path);
  BOOL obsidian = [relative isEqualToString:@".obsidian"] || [relative hasPrefix:@".obsidian/"];
  if (!obsidian) {
    return YES;
  }
  if ([mode isEqualToString:@"read"]) {
    return IsObsidianConfig(relative);
  }
  return NO;
}

@interface VaultAccessModule : NSObject <RCTBridgeModule, UIDocumentPickerDelegate>
@end

@implementation VaultAccessModule {
  RCTPromiseResolveBlock _resolve;
  RCTPromiseRejectBlock _reject;
  NSURL *_scopedURL;
  UIDocumentPickerViewController *_picker;
}

RCT_EXPORT_MODULE(VaultAccess)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (NSString *)currentRoot
{
  @synchronized(self) {
    return _scopedURL.path;
  }
}

- (void)replaceScope:(NSURL *)url
{
  @synchronized(self) {
    if (_scopedURL != nil && _scopedURL != url) {
      [_scopedURL stopAccessingSecurityScopedResource];
    }
    _scopedURL = url;
  }
}

- (void)finishReject:(NSString *)code message:(NSString *)message
{
  RCTPromiseRejectBlock reject = _reject;
  _resolve = nil;
  _reject = nil;
  _picker = nil;
  if (reject != nil) {
    reject(code, message, nil);
  }
}

- (void)finishResolve:(NSDictionary *)result
{
  RCTPromiseResolveBlock resolve = _resolve;
  _resolve = nil;
  _reject = nil;
  _picker = nil;
  if (resolve != nil) {
    resolve(result);
  }
}

- (NSDictionary *)payloadForURL:(NSURL *)url bookmark:(NSString *)bookmark stale:(BOOL)stale
{
  NSString *name = url.lastPathComponent;
  if (name.length == 0) {
    name = @"Vault";
  }
  return @{
    @"bookmark": bookmark ?: @"",
    @"displayName": name,
    @"path": url.path ?: @"",
    @"stale": @(stale),
  };
}

- (NSString *)bookmarkForURL:(NSURL *)url error:(NSError **)error
{
  NSData *data = [url bookmarkDataWithOptions:NSURLBookmarkCreationMinimalBookmark
               includingResourceValuesForKeys:nil
                                relativeToURL:nil
                                        error:error];
  if (data == nil) {
    return nil;
  }
  return [data base64EncodedStringWithOptions:0];
}

RCT_EXPORT_METHOD(pickFolder:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self->_resolve != nil) {
      reject(@"busy", @"The folder picker is already open.", nil);
      return;
    }
    UIViewController *presenter = RCTPresentedViewController();
    if (presenter == nil) {
      reject(@"no_view", @"The folder picker could not be opened.", nil);
      return;
    }
    UIDocumentPickerViewController *picker =
      [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeFolder]
                                                                  asCopy:NO];
    picker.allowsMultipleSelection = NO;
    picker.delegate = self;
    if (picker.popoverPresentationController != nil) {
      picker.popoverPresentationController.sourceView = presenter.view;
      picker.popoverPresentationController.sourceRect = CGRectMake(
        CGRectGetMidX(presenter.view.bounds),
        CGRectGetMidY(presenter.view.bounds),
        1,
        1);
    }
    self->_resolve = resolve;
    self->_reject = reject;
    self->_picker = picker;
    [presenter presentViewController:picker animated:YES completion:nil];
  });
}

RCT_EXPORT_METHOD(resolveBookmark:(NSString *)bookmark
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSData *data = [[NSData alloc] initWithBase64EncodedString:bookmark options:0];
  if (data == nil) {
    reject(@"lapsed", @"The saved vault folder could not be opened.", nil);
    return;
  }
  BOOL stale = NO;
  NSError *error = nil;
  NSURL *url = [NSURL URLByResolvingBookmarkData:data
                                         options:NSURLBookmarkResolutionWithoutUI
                                   relativeToURL:nil
                             bookmarkDataIsStale:&stale
                                           error:&error];
  if (url == nil || error != nil) {
    reject(@"lapsed", @"The saved vault folder could not be opened.", nil);
    return;
  }
  if (![url startAccessingSecurityScopedResource]) {
    reject(@"lapsed", @"The saved vault folder could not be opened.", nil);
    return;
  }
  NSString *encoded = bookmark;
  if (stale) {
    NSString *fresh = [self bookmarkForURL:url error:nil];
    if (fresh != nil) {
      encoded = fresh;
    }
  }
  [self replaceScope:url];
  resolve([self payloadForURL:url bookmark:encoded stale:stale]);
}

RCT_EXPORT_METHOD(stopAccess)
{
  @synchronized(self) {
    if (_scopedURL != nil) {
      [_scopedURL stopAccessingSecurityScopedResource];
      _scopedURL = nil;
    }
  }
}

RCT_EXPORT_METHOD(listDir:(NSString *)path
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSString *root = [self currentRoot];
  if (root == nil) {
    reject(@"lapsed", @"The vault folder is not open.", nil);
    return;
  }
  if (!PathAllowed(root, path, @"list")) {
    reject(@"escape", @"That path is outside the vault.", nil);
    return;
  }
  NSError *error = nil;
  NSURL *dir = [NSURL fileURLWithPath:path];
  NSArray<NSURL *> *urls = [[NSFileManager defaultManager]
    contentsOfDirectoryAtURL:dir
      includingPropertiesForKeys:@[
        NSURLIsDirectoryKey,
        NSURLIsSymbolicLinkKey,
        NSURLFileSizeKey,
        NSURLContentModificationDateKey,
      ]
                         options:0
                           error:&error];
  if (urls == nil) {
    if (error.domain == NSCocoaErrorDomain &&
        (error.code == NSFileReadNoPermissionError || error.code == NSFileReadNoSuchFileError)) {
      NSString *code = error.code == NSFileReadNoSuchFileError ? @"not_found" : @"lapsed";
      reject(code, @"The vault folder could not be read.", nil);
      return;
    }
    reject(@"io", @"The vault folder could not be read.", nil);
    return;
  }
  NSMutableArray *entries = [NSMutableArray arrayWithCapacity:urls.count];
  for (NSURL *url in urls) {
    NSString *name = url.lastPathComponent;
    if (name.length == 0 || [name isEqualToString:@"."] || [name isEqualToString:@".."]) {
      continue;
    }
    NSNumber *linkNum = nil;
    NSNumber *dirNum = nil;
    NSNumber *sizeNum = nil;
    NSDate *modified = nil;
    [url getResourceValue:&linkNum forKey:NSURLIsSymbolicLinkKey error:nil];
    [url getResourceValue:&dirNum forKey:NSURLIsDirectoryKey error:nil];
    [url getResourceValue:&sizeNum forKey:NSURLFileSizeKey error:nil];
    [url getResourceValue:&modified forKey:NSURLContentModificationDateKey error:nil];
    BOOL isSymlink = linkNum.boolValue;
    double mtimeMs = modified != nil ? modified.timeIntervalSince1970 * 1000.0 : 0;
    [entries addObject:@{
      @"name": name,
      @"isDirectory": @(isSymlink ? NO : dirNum.boolValue),
      @"isSymlink": @(isSymlink),
      @"size": @(isSymlink ? 0 : sizeNum.unsignedLongLongValue),
      @"mtimeMs": @(mtimeMs),
    }];
  }
  resolve(entries);
}

RCT_EXPORT_METHOD(readFile:(NSString *)path
                  maxBytes:(nonnull NSNumber *)maxBytes
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSString *root = [self currentRoot];
  if (root == nil) {
    reject(@"lapsed", @"The vault folder is not open.", nil);
    return;
  }
  if (!PathAllowed(root, path, @"read")) {
    reject(@"escape", @"That path is outside the vault.", nil);
    return;
  }
  NSError *error = nil;
  NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:path error:&error];
  if (attrs == nil) {
    if (error.domain == NSCocoaErrorDomain && error.code == NSFileReadNoPermissionError) {
      reject(@"lapsed", @"The vault folder could not be read.", nil);
      return;
    }
    reject(@"not_found", @"That note was not found.", nil);
    return;
  }
  if (![attrs[NSFileType] isEqualToString:NSFileTypeRegular]) {
    reject(@"not_found", @"That path is not a note.", nil);
    return;
  }
  unsigned long long fileSize = [attrs fileSize];
  NSUInteger requested = (NSUInteger)MAX(0, maxBytes.longLongValue);
  if (requested > kMaxReadBytes) {
    requested = kMaxReadBytes;
  }
  NSUInteger toRead = (NSUInteger)MIN((unsigned long long)requested, fileSize);
  NSFileHandle *handle = [NSFileHandle fileHandleForReadingAtPath:path];
  if (handle == nil) {
    reject(@"io", @"The note could not be read.", nil);
    return;
  }
  NSData *data = [handle readDataOfLength:toRead];
  [handle closeFile];
  NSString *text = UTF8Prefix(data);
  if (text == nil) {
    reject(@"not_text", @"That file is not a text note.", nil);
    return;
  }
  resolve(@{
    @"text": text,
    @"size": @(fileSize),
    @"truncated": @(fileSize > data.length),
  });
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller
  didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls
{
  NSURL *url = urls.firstObject;
  if (url == nil) {
    [self finishReject:@"cancelled" message:@"The folder picker was cancelled."];
    return;
  }
  if (![url startAccessingSecurityScopedResource]) {
    [self finishReject:@"lapsed" message:@"That folder could not be opened."];
    return;
  }
  NSNumber *isDir = nil;
  [url getResourceValue:&isDir forKey:NSURLIsDirectoryKey error:nil];
  if (!isDir.boolValue) {
    [url stopAccessingSecurityScopedResource];
    [self finishReject:@"io" message:@"Choose a folder, not a file."];
    return;
  }
  NSError *error = nil;
  NSString *bookmark = [self bookmarkForURL:url error:&error];
  if (bookmark == nil) {
    [url stopAccessingSecurityScopedResource];
    [self finishReject:@"io" message:@"That folder could not be saved for next time."];
    return;
  }
  [self replaceScope:url];
  [self finishResolve:[self payloadForURL:url bookmark:bookmark stale:NO]];
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller
{
  [self finishReject:@"cancelled" message:@"The folder picker was cancelled."];
}

- (BOOL)guardWrite:(NSString *)path rejecter:(RCTPromiseRejectBlock)reject
{
  NSString *root = [self currentRoot];
  if (root == nil) {
    reject(@"lapsed", @"The vault folder is not open.", nil);
    return NO;
  }
  if (!PathAllowed(root, path, @"write")) {
    reject(@"escape", @"That path is outside the vault.", nil);
    return NO;
  }
  return YES;
}

RCT_EXPORT_METHOD(writeFile:(NSString *)path
                  contents:(NSString *)contents
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  if (![self guardWrite:path rejecter:reject]) {
    return;
  }
  NSString *temporary = [path stringByAppendingString:@".pocketpal-tmp"];
  NSError *error = nil;
  BOOL wrote = [contents writeToFile:temporary atomically:YES encoding:NSUTF8StringEncoding error:&error];
  if (!wrote) {
    reject(@"io", @"The note could not be written.", nil);
    return;
  }
  NSFileManager *files = [NSFileManager defaultManager];
  [files createDirectoryAtPath:[path stringByDeletingLastPathComponent]
   withIntermediateDirectories:YES
                    attributes:nil
                         error:nil];
  if ([files fileExistsAtPath:path]) {
    if (![files removeItemAtPath:path error:&error]) {
      [files removeItemAtPath:temporary error:nil];
      reject(@"io", @"The note could not be replaced.", nil);
      return;
    }
  }
  if (![files moveItemAtPath:temporary toPath:path error:&error]) {
    reject(@"io", @"The note could not be written.", nil);
    return;
  }
  resolve(@YES);
}

RCT_EXPORT_METHOD(removeFile:(NSString *)path
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  if (![self guardWrite:path rejecter:reject]) {
    return;
  }
  NSError *error = nil;
  if (![[NSFileManager defaultManager] removeItemAtPath:path error:&error]) {
    reject(@"io", @"The note could not be removed.", nil);
    return;
  }
  resolve(@YES);
}

RCT_EXPORT_METHOD(makeDir:(NSString *)path
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  if (![self guardWrite:path rejecter:reject]) {
    return;
  }
  NSError *error = nil;
  BOOL ok = [[NSFileManager defaultManager] createDirectoryAtPath:path
                                    withIntermediateDirectories:YES
                                                     attributes:nil
                                                          error:&error];
  if (!ok) {
    reject(@"io", @"The folder could not be created.", nil);
    return;
  }
  resolve(@YES);
}

RCT_EXPORT_METHOD(renamePath:(NSString *)from
                  to:(NSString *)to
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  if (![self guardWrite:from rejecter:reject] || ![self guardWrite:to rejecter:reject]) {
    return;
  }
  NSFileManager *files = [NSFileManager defaultManager];
  [files createDirectoryAtPath:[to stringByDeletingLastPathComponent]
   withIntermediateDirectories:YES
                    attributes:nil
                         error:nil];
  NSError *error = nil;
  if (![files moveItemAtPath:from toPath:to error:&error]) {
    reject(@"io", @"The note could not be moved.", nil);
    return;
  }
  resolve(@YES);
}

@end
