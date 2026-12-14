import { Storage } from '@google-cloud/storage';

import { StorageInterface } from './StorageInterface';

export class GCSStorage implements StorageInterface {
  private storage;
  private bucketName;

  constructor() {
    if (!process.env.GCP_BUCKET_NAME) {
      throw new Error('GCS bucket name not configured');
    }

    this.storage = new Storage();
    this.bucketName = process.env.GCP_BUCKET_NAME;
  }

  async copyFile(sourcePath: string, destinationPath: string): Promise<void> {
    console.log('Copying file from', sourcePath, 'to', destinationPath);

    const copyDestination = this.storage.bucket(this.bucketName).file(destinationPath);
    await this.storage.bucket(this.bucketName).file(sourcePath).copy(copyDestination);
    console.log(
      `gs://${this.bucketName}/${sourcePath} copied to gs://${this.bucketName}/${destinationPath}`
    );
  }

  async listDirectories(directory: string): Promise<string[]> {
    // GCS returns file names as fully qualified paths
    const [files] = await this.storage.bucket(this.bucketName).getFiles({
      prefix: directory,
      delimiter: directory.charAt(directory.length - 1) === '/' ? '' : '/',
    });

    // remove directory path from the file name in result
    //only return the first folder name in resulting path
    const innerFolders = files.map((file: any) => {
      return file.name
        .replace(directory, '')
        .replace(/^\/+|\/+$/g, '')
        .split('/')[0];
    });

    return innerFolders.filter((value, index, array) => array.indexOf(value) === index);
  }

  async uploadFile(path: string, file: Buffer): Promise<string> {
    const fileObject = this.storage.bucket(this.bucketName).file(path);
    await fileObject.save(file);
    console.log(`gs://${this.bucketName}/${path} uploaded`);
    return path;
  }

  async downloadFile(path: string): Promise<Buffer> {
    const [file] = await this.storage.bucket(this.bucketName).file(path).download();
    return file;
  }

  // GCS matches `prefix` as a raw string, so `updates/4.0.1` would also match
  // `updates/4.0.12/...`. A directory must always be addressed with a trailing slash.
  private static asDirectoryPrefix(directory: string): string {
    return directory.endsWith('/') ? directory : `${directory}/`;
  }

  async fileExists(path: string): Promise<boolean> {
    const bucket = this.storage.bucket(this.bucketName);

    const [isFile] = await bucket.file(path).exists();
    if (isFile) {
      return true;
    }

    // Not an object, so it exists only if it is a directory that contains objects.
    const [children] = await bucket.getFiles({
      prefix: GCSStorage.asDirectoryPrefix(path),
      maxResults: 1,
    });
    return children.length > 0;
  }

  async listFiles(directory: string): Promise<
    {
      name: string;
      updated_at: string;
      created_at: string;
      metadata: { size: number; mimetype: string };
    }[]
  > {
    // GCS returns file names as fully qualified paths
    const prefix = GCSStorage.asDirectoryPrefix(directory);
    const [files] = await this.storage.bucket(this.bucketName).getFiles({
      prefix,
      // Direct children only, like the local and Supabase storages.
      delimiter: '/',
    });

    return (
      files
        // Skip the zero-byte placeholder object some tools create for the directory itself.
        .filter((file: any) => file.name !== prefix)
        .map((file: any) => ({
          // remove directory path from the file name in result
          name: file.name.split('/').pop(),
          updated_at: file.metadata.updated,
          created_at: file.metadata.timeCreated,
          metadata: {
            size: file.metadata.size,
            mimetype: file.metadata.contentType,
          },
        }))
    );
  }
}
