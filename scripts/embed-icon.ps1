param(
    [Parameter(Mandatory=$true)][string]$ExePath,
    [Parameter(Mandatory=$true)][string]$IcoPath
)

$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class PeIconEmbedder {
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr BeginUpdateResourceW(string pFileName, bool bDeleteExistingResources);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool UpdateResourceW(IntPtr hUpdate, IntPtr lpType, IntPtr lpName, ushort wLanguage, byte[] lpData, uint cbData);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool EndUpdateResourceW(IntPtr hUpdate, bool fDiscard);

    public static void Embed(string exePath, string icoPath) {
        byte[] ico = File.ReadAllBytes(icoPath);
        if (ico.Length < 6) throw new Exception("Invalid ICO file.");

        ushort reserved = BitConverter.ToUInt16(ico, 0);
        ushort type = BitConverter.ToUInt16(ico, 2);
        ushort count = BitConverter.ToUInt16(ico, 4);
        if (reserved != 0 || type != 1 || count == 0) throw new Exception("Unsupported ICO header.");

        IntPtr hUpdate = BeginUpdateResourceW(exePath, false);
        if (hUpdate == IntPtr.Zero) throw new Exception("BeginUpdateResourceW failed: " + Marshal.GetLastWin32Error());

        try {
            // Build GRPICONDIR (6 bytes header + 14 bytes per entry)
            using (var ms = new MemoryStream())
            using (var bw = new BinaryWriter(ms)) {
                bw.Write((ushort)0);
                bw.Write((ushort)1);
                bw.Write(count);

                for (int i = 0; i < count; i++) {
                    int entryOff = 6 + i * 16;
                    byte w = ico[entryOff + 0];
                    byte h = ico[entryOff + 1];
                    byte colorCount = ico[entryOff + 2];
                    byte res = ico[entryOff + 3];
                    ushort planes = BitConverter.ToUInt16(ico, entryOff + 4);
                    ushort bitCount = BitConverter.ToUInt16(ico, entryOff + 6);
                    uint bytesInRes = BitConverter.ToUInt32(ico, entryOff + 8);
                    uint imgOffset = BitConverter.ToUInt32(ico, entryOff + 12);

                    byte[] imgBytes = new byte[bytesInRes];
                    Buffer.BlockCopy(ico, (int)imgOffset, imgBytes, 0, (int)bytesInRes);

                    ushort iconId = (ushort)(i + 1);
                    // RT_ICON = 3
                    if (!UpdateResourceW(hUpdate, (IntPtr)3, (IntPtr)iconId, 1033, imgBytes, bytesInRes)) {
                        throw new Exception("UpdateResourceW(RT_ICON) failed: " + Marshal.GetLastWin32Error());
                    }

                    bw.Write(w);
                    bw.Write(h);
                    bw.Write(colorCount);
                    bw.Write(res);
                    bw.Write(planes);
                    bw.Write(bitCount);
                    bw.Write(bytesInRes);
                    bw.Write(iconId);
                }

                byte[] grpBytes = ms.ToArray();
                // RT_GROUP_ICON = 14, resource ID = 1
                if (!UpdateResourceW(hUpdate, (IntPtr)14, (IntPtr)1, 1033, grpBytes, (uint)grpBytes.Length)) {
                    throw new Exception("UpdateResourceW(RT_GROUP_ICON) failed: " + Marshal.GetLastWin32Error());
                }
            }

            if (!EndUpdateResourceW(hUpdate, false)) {
                throw new Exception("EndUpdateResourceW failed: " + Marshal.GetLastWin32Error());
            }
        } catch {
            EndUpdateResourceW(hUpdate, true);
            throw;
        }
    }
}
"@

[PeIconEmbedder]::Embed($ExePath, $IcoPath)
Write-Output "Embedded Arona icon into $ExePath successfully!"
