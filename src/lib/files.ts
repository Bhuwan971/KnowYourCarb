import { Platform, Share } from 'react-native';

// Hands a text file to the person: a download in the browser, the share sheet on a phone.
export async function saveTextFile(name: string, text: string, mime: string) {
  if (Platform.OS !== 'web') {
    await Share.share({ message: text, title: name });
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Browser only: asks for one file and resolves with its text, or null when nothing was chosen.
// A file that was chosen but can't be read rejects, so the screen can say so.
export function pickTextFile(accept: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file.text().then(resolve, () => reject(new Error('That file couldn’t be read.')));
    };
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
