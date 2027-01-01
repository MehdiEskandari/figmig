# Use Figmig from an MCP client

The editor supplies the live document. A local agent service relays commands to the browser. The MCP client starts its own Node process over stdio. Keep the editor tab open while using it.

## Connect locally

1. Follow [Personal setup](../../README.md#personal-setup). Keep `npm run start:local` running and open [the design editor](http://127.0.0.1:8123/design/).
2. In another terminal at the repository root, run `npm run start:agents`. The default address is `http://127.0.0.1:8130`. Open a draft or an imported file. Reload the tab if the agent started after the editor.
3. In a client with JSON stdio configuration, merge this entry into your existing `mcpServers`. Replace the absolute path with the one in your checkout. The bundle includes its dependencies. Use Node.js 24.

```json
{
  "mcpServers": {
    "figmig": {
      "command": "node",
      "args": ["/absolute/path/to/figmig/plugins/figmig-codex/scripts/mcp-server.mjs"]
    }
  }
}
```

The [Figmig Codex plugin](../../plugins/figmig-codex) already declares this server. For Codex, skip the JSON configuration and run the following from the repository root.

```sh
codex plugin marketplace add "$PWD"
codex plugin add figmig-codex@figmig
```

Restart the MCP client after installation. Keep only one Figmig registration enabled. If updating an older local copy, check the version reported by the running server after restarting.

4. Ask the client to call `figmig_get_capabilities`, then `figmig_list_viewers`. Version 0.4.0 has twelve tools. Capabilities work offline. For a first live check, select a frame and try this prompt.

> Inspect my selected frame in Figmig. Find the text layers, show their type styles and bound variables, and render the frame as a PNG. Leave the canvas unchanged.

## Pick the right document

Call `figmig_get_context` with a viewer's `clientId`. Check `active`, `context.file`, `context.page` and `context.selection`. An inactive record may be a saved snapshot. With several active viewers, writes require a client id. Pin the viewer even for reads if you are switching between tabs.

| Tool | What to use it for |
| --- | --- |
| `figmig_get_capabilities` | Check server version, formats, supported operations and limits |
| `figmig_list_viewers` | Find active editor tabs by file, page or selection |
| `figmig_get_context` | Get a revision and a scene preview, set `sceneLimit` to 0 for just the selection and file |
| `figmig_get_metadata` | Inspect hierarchy, bounds and child counts for a page or subtree |
| `figmig_search_nodes` | Find layers by name substring, type or both |
| `figmig_get_design_context` | Inspect visual properties, typography, layout, component references and per-layer Dev Mode code |
| `figmig_get_variable_defs` | Find referenced variables, modes, aliases and linked styles, with inferred signals reported separately |
| `figmig_get_screenshot` | Render a layer by `nodeId` without changing the selection, in JPEG or transparent PNG with `maxSide` from 64 to 2048 |
| `figmig_capture_evidence` | Capture the selection, optionally requiring a specific `selectionId` |
| `figmig_apply_operations` | Edit the selected layer or its descendants as one undoable batch |
| `figmig_create_on_empty_page` | Create the first root and its children on a verified empty page |
| `figmig_get_command_status` | Recover the outcome by `commandId` or by `clientId` plus `requestId` |

Read tools operate on the active page. Metadata and search default to the page. Detailed context and variables default to the selection, then the page. Pass a `nodeId` for a subtree. Use `depth` up to 32 and `limit` up to 100. Copy `nextOffset` into `offset` until it is null, including after an empty search batch. Keep the same filters and `expectedRevision`. If a traversal hits a limit, narrow it to a smaller subtree. A scene preview contains at most 180 records.

For code, choose `css`, `swiftui`, `uikit`, `compose`, `xml`, `json` or `none`. These are per-layer snippets. Check `codeTruncated` and request fewer layers for long results.

## Make a guarded edit

Read context and capture the selected layer first. For example, to change a selected card's corner radius, replace each placeholder with its value from context and generate a new request id.

```json
{
  "clientId": "<clientId>",
  "expectedFileId": "<context.fileId>",
  "expectedPageId": "<context.page.id>",
  "expectedRevision": "<context.revision>",
  "expectedSelectionId": "<context.selection.id>",
  "requestId": "<unique id for this edit>",
  "operations": [
    {
      "type": "patch_node",
      "targetId": "<context.selection.id>",
      "payload": { "cornerRadius": 16 }
    }
  ]
}
```

Submit this to `figmig_apply_operations`. Inspect the receipt and image. Read context again before editing further. A changed revision means the document needs another review. The file id identifies the open document instance and can change on reload.

- Send simple edits in their own batch. Use `rename_selection`, `set_text`, `set_fill`, `set_opacity` or `set_visibility` with `value`, `set_position` with `x` and `y`, or `set_size` with `width` and `height`.
- For structural edits use `patch_node`, `create_node`, `duplicate_node`, `reparent_node` or `delete_node`. Use unique references such as `new:card` for creates and duplicates. Only later operations can use that reference. Select the containing frame before moving or deleting a child. Coordinates are in document space.
- For a blank page, use `figmig_create_on_empty_page` with the same fields except `expectedSelectionId`. Start with `create_node`, set `parentId` to the page id and specify a `ref`. Add children under that root by reference. The editor verifies emptiness and selects the new root.
- A batch accepts up to 96 operations and a 1 MiB request. The editor validates fields and rejects locked, invalid or out-of-scope targets. The bridge does not accept arbitrary code.

## Add photos to a design

Use `create_node` or `patch_node` with a rectangle or frame. For example, replace the placeholder below with the base64 data from a local JPEG.

```json
{
  "type": "create_node",
  "ref": "new:cover",
  "parentId": "<selected frame id>",
  "payload": {
    "type": "RECTANGLE", "name": "Cover", "width": 720, "height": 420,
    "fill": { "type": "IMAGE", "dataUrl": "data:image/jpeg;base64,<encoded bytes>", "scaleMode": "FILL" }
  }
}
```

Use `FILL` to cover the rectangle or `FIT` to show the entire image. Only still JPEG, PNG and WebP data URLs are accepted. Each batch supports eight photos, up to 700 KiB of combined file data before base64 encoding and 16,777,216 combined pixels. Each side is limited to 8192 pixels. The editor decodes the images before changing the canvas. The photo travels with the layer in local copies. Replacing a linked fill, stroke or effect detaches just the edited style.

Use numeric dimensions for a fixed size. Set the corresponding layout sizing to `FILL` or `HUG` explicitly to keep that behavior. A text layer with a width and no height wraps and grows vertically. Change the parent's padding or spacing to position children in Auto Layout.

## Recover from interruptions

If a write returns an evidence error, inspect the receipt before doing anything else. Use a separate screenshot to verify a successful edit. If the client disconnects, call `figmig_get_command_status` with the original viewer and request id. Do not resubmit with a new id until you inspect the current document. The service retains the latest 100 write identifiers across restarts. A lost result can be marked `outcomeUnknown`. Open the file and check what changed.

If there are no active viewers, check that the design tab is open, the agent service is running, and both are up to date. Production and prototype surfaces do not automatically load the local bridge. For a custom editor origin set `FIGMIG_AGENT_ALLOWED_ORIGINS` to the exact comma-separated origins before starting the agent service. Keep the relay on loopback. It is intended for a trusted local user. Local context, including layer text, is stored in `~/.figmig-agents/state.json` by default. Override with `FIGMIG_AGENT_STATE_FILE`. The connected client receives the design data it requests.

For development run `npm run test:agents` and rebuild the checked-in bundle with `npm run build:figmig-codex-plugin` after changing the MCP server.
