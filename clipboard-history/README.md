# Clipboard History

Enable **Record in Background** to keep up to 10 recent text and link entries on your iPhone. Open Clipboard History to see your saved entries and copy one back to the clipboard. Recording runs through Swipt's background service and requires a working Swipt device connection.

History stays in the Swiplet's local data directory. You can pause recording at any time. To remove saved entries, pause recording, then open **Swiplet Info** and select **Clear Data**.

The service samples once per second. Multiple copies between samples may leave only the last item in the history. It skips blank text, consecutive identical samples, and items the device refuses to expose.

## Development

Run `bun run check` from this workspace to type-check and `bun test clipboard-history` from the repository root to run the tests.
