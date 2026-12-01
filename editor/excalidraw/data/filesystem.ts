import { MIME_TYPES } from "@excalidraw/common";
import {
  fileOpen as _fileOpen,
  fileSave as _fileSave,
  supported as nativeFileSystemSupported,
} from "browser-fs-access";

import { normalizeFile } from "./blob";

type FILE_EXTENSION = Exclude<keyof typeof MIME_TYPES, "binary">;

export const fileOpen = async <M extends boolean | undefined = false>(opts: {
  container: HTMLElement;
  extensions?: FILE_EXTENSION[];
  description: string;
  multiple?: M;
}): Promise<M extends false | undefined ? File : File[]> => {
  // an unsafe TS hack, alas not much we can do AFAIK
  type RetType = M extends false | undefined ? File : File[];

  const mimeTypes = opts.extensions?.reduce((mimeTypes, type) => {
    mimeTypes.push(MIME_TYPES[type]);

    return mimeTypes;
  }, [] as string[]);

  const extensions = opts.extensions?.reduce((acc, ext) => {
    if (ext === "jpg") {
      return acc.concat(".jpg", ".jpeg");
    }
    return acc.concat(`.${ext}`);
  }, [] as string[]);

  const files = nativeFileSystemSupported
    ? await _fileOpen({
        description: opts.description,
        extensions,
        mimeTypes,
        multiple: opts.multiple ?? false,
      })
    : await new Promise<File | File[]>((resolve, reject) => {
        const input = opts.container.ownerDocument.createElement("input");
        input.type = "file";
        input.hidden = true;
        input.multiple = opts.multiple ?? false;
        input.accept = [...(mimeTypes ?? []), ...(extensions ?? [])].join(",");
        input.setAttribute("aria-label", opts.description);
        input.addEventListener(
          "cancel",
          () => {
            input.remove();
            reject(new DOMException("File selection cancelled", "AbortError"));
          },
          { once: true },
        );
        input.addEventListener(
          "change",
          () => {
            input.remove();
            const files = Array.from(input.files ?? []);
            if (!files[0]) {
              reject(new Error("No file was selected. Choose a file and try again."));
            } else {
              resolve(input.multiple ? files : files[0]);
            }
          },
          { once: true },
        );
        opts.container.append(input);
        try {
          if (typeof input.showPicker === "function") input.showPicker();
          else input.click();
        } catch (error) {
          input.remove();
          reject(error);
        }
      });

  if (Array.isArray(files)) {
    return (await Promise.all(files.map((file) => normalizeFile(file)))) as RetType;
  }
  return (await normalizeFile(files)) as RetType;
};

export const fileSave = (
  blob: Blob | Promise<Blob>,
  opts: {
    /** supply without the extension */
    name: string;
    /** file extension */
    extension: FILE_EXTENSION;
    mimeTypes?: string[];
    description: string;
    /** existing FileSystemFileHandle */
    fileHandle?: FileSystemFileHandle | null;
  },
) => {
  return _fileSave(
    blob,
    {
      fileName: `${opts.name}.${opts.extension}`,
      description: opts.description,
      extensions: [`.${opts.extension}`],
      mimeTypes: opts.mimeTypes,
    },
    opts.fileHandle,
    false,
  );
};

export { nativeFileSystemSupported };
