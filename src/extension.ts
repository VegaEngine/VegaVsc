import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import play = require('play-sound');

const COMMAND_SPECS = {
    'text': {
        'disp': [['string', 'content']],
        'speak': [['var_or_val', 'dub-key'], ['string', 'content']]
    },
    'choice': {
        'add': [['string', 'content']],
        'show': [['register', 'result']]
    },
    'calc': {
        'add': [['var_or_val', 'value'], ['register', 'result']],
        'sub': [['var_or_val', 'value'], ['register', 'result']],
        'mul': [['var_or_val', 'value'], ['register', 'result']],
        'div': [['var_or_val', 'value'], ['register', 'result']],
        'mod': [['var_or_val', 'value'], ['register', 'result']],
        'set': [['var_or_val', 'value'], ['register', 'result']],
        'random': [['register', 'result']]
    },
    'sbrt': {
        'jump': [['label', 'label']],
        'call': [['label', 'label']],
        'jump-if': [['register', 'register'], ['var_or_val', 'value'], ['label', 'label']],
        'call-if': [['register', 'register'], ['var_or_val', 'value'], ['label', 'label']],
        'ret': [],
        'wait': [['var_or_val', 'frame']],
        'next': [['id', 'script']]
    },
    'char': {
        'enter': [['id', 'character']],
        'show': [['id', 'character']],
        'exit': [['id', 'character']],
        'hide': [['id', 'character']],
        'select': [['id', 'character']],
        'emote': [['id', 'emote']],
        'move': [['var_or_val', 'x'], ['var_or_val', 'y']]
    },
    'sound': {
        'play': [['file', 'sound']]
    },
    'env': {
        'change': [['id', 'environment']],
        'mute': [],
        'unmute': []
    },
    'image': {
        'show': [['file', 'image']],
        'hide': []
    },
    'SPECIAL': {
        'SAVE': [], 'LOAD': [], 'ARREST': [], 'LOCK': [],
        'UNLOCK': [], 'CRASH': [], 'END': [], 'NAMEINPUT': []
    },
    'coll': {
        'cg': [['file', 'cg']]
    }
};

function getArgumentInfo(document: vscode.TextDocument, position: vscode.Position): { word: string, argType: string, argName: string } | undefined {
    const line = document.lineAt(position.line).text;
    const parts = line.trim().split(/\s+/);
    const command = parts[0];
    const subCommand = parts[1];

    if (!command || !subCommand) {
        return;
    }

    const spec = (COMMAND_SPECS as any)[command];
    if (!spec) {
        return;
    }

    const commandSpec = spec[subCommand];
    if (!commandSpec) {
        return;
    }

    let argIndex = -1;
    let accumulatedLength = line.indexOf(subCommand) + subCommand.length + 1;
    for (let i = 0; i < commandSpec.length; i++) {
        const arg = parts[i + 2];
        if (!arg) {
            continue;
        }
        if (position.character >= accumulatedLength && position.character < accumulatedLength + arg.length) {
            argIndex = i;
            break;
        }
        accumulatedLength += arg.length + 1;
    }

    if (argIndex === -1) {
        return;
    }

    const argSpec = commandSpec[argIndex];
    if (!argSpec) {
        return;
    }

    const [argType, argName] = argSpec;
    const word = parts[argIndex + 2];

    if (!word) {
        return;
    }

    return { word, argType, argName };
}

class VegaHoverProvider implements vscode.HoverProvider {
    provideHover(document: vscode.TextDocument, position: vscode.Position, token: vscode.CancellationToken): vscode.ProviderResult<vscode.Hover> {
        const argInfo = getArgumentInfo(document, position);
        if (!argInfo) {
            return;
        }

        const { word, argType, argName } = argInfo;

        if (argName === 'script') {
            const currentDir = path.dirname(document.uri.fsPath);
            const filePath = path.join(currentDir, word + '.vrs');
            if (fs.existsSync(filePath)) {
                return new vscode.Hover(new vscode.MarkdownString(`[${filePath}](${vscode.Uri.file(filePath).toString()})`));
            } else {
                return new vscode.Hover(new vscode.MarkdownString(`File not found: ${filePath}`));
            }
        }

        if (argType === 'file') {
            const rootFolder = vscode.workspace.getConfiguration('vegartextension').get<string>('rootFolder');
            if (!rootFolder) {
                return new vscode.Hover(new vscode.MarkdownString(`Please set "vegartextension.rootFolder" in your settings.`));
            }

            const filePath = path.join(rootFolder, word);

            if (fs.existsSync(filePath)) {
                const uri = vscode.Uri.file(filePath);
                if (argName === 'image' || argName === 'cg') {
                    const image = fs.readFileSync(filePath);
                    const base64Image = image.toString('base64');
                    const markdown = new vscode.MarkdownString(`![${word}](data:image/png;base64,${base64Image})`);
                    return new vscode.Hover(markdown);
                }
                if (argName === 'sound') {
                    const args = encodeURIComponent(JSON.stringify({ path: filePath }));
                    const commandUri = vscode.Uri.parse(`command:vega.playSound?${args}`);
                    const markdown = new vscode.MarkdownString(`[Play Sound](${commandUri})`);
                    markdown.isTrusted = true;
                    return new vscode.Hover(markdown);
                }
                return new vscode.Hover(new vscode.MarkdownString(`[${filePath}](${uri.toString()})`));
            } else {
                return new vscode.Hover(new vscode.MarkdownString(`File not found: ${filePath}`));
            }
        }

        return;
    }
}

class VegaDefinitionProvider implements vscode.DefinitionProvider {
    provideDefinition(document: vscode.TextDocument, position: vscode.Position, token: vscode.CancellationToken): vscode.ProviderResult<vscode.Location | vscode.Location[] | vscode.LocationLink[]> {
        const argInfo = getArgumentInfo(document, position);
        if (!argInfo) {
            return;
        }

        const { word, argType, argName } = argInfo;

        if (argName === 'label') {
            const label = word;
            for (let i = 0; i < document.lineCount; i++) {
                const line = document.lineAt(i);
                if (line.text.trim().startsWith(`${label}`)) {
                    return new vscode.Location(document.uri, line.range);
                }
            }
        }

        if (argName === 'script') {
            const scriptName = word;
            const currentDir = path.dirname(document.uri.fsPath);
            const filePath = path.join(currentDir, scriptName + '.vrs');
            if (fs.existsSync(filePath)) {
                return new vscode.Location(vscode.Uri.file(filePath), new vscode.Position(0, 0));
            }
        }

        if (argName === 'image' || argName === 'cg') {
            const rootFolder = vscode.workspace.getConfiguration('vegartextension').get<string>('rootFolder');
            if (!rootFolder) {
                return;
            }
            const filePath = path.join(rootFolder, word);
            if (fs.existsSync(filePath)) {
                vscode.commands.executeCommand('vega.openImage', { path: filePath });
            }
        }

        return;
    }
}

export function activate(context: vscode.ExtensionContext) {
    console.log('Congratulations, your extension "vega-script-extension" is now active!');

    const playSoundCommand = vscode.commands.registerCommand('vega.playSound', (args) => {
        const player = play({});
        player.play(args.path, (err: Error | null) => {
            if (err) {
                vscode.window.showErrorMessage(`Could not play sound: ${err}`);
            }
        });
    });

    const openImageCommand = vscode.commands.registerCommand('vega.openImage', (args) => {
        vscode.env.openExternal(vscode.Uri.file(args.path));
    });

    // Register Completion Provider
    const completionProvider = vscode.languages.registerCompletionItemProvider('vegascript', {
        provideCompletionItems(document: vscode.TextDocument, position: vscode.Position, token: vscode.CancellationToken, context: vscode.CompletionContext) {
            const linePrefix = document.lineAt(position).text.substring(0, position.character);
            const parts = linePrefix.trim().split(/\s+/);

            if (parts.length === 1 && !linePrefix.endsWith(' ')) {
                return Object.keys(COMMAND_SPECS).map(section => {
                    const item = new vscode.CompletionItem(section, vscode.CompletionItemKind.Module);
                    item.detail = `Command section`;
                    return item;
                });
            }

            if (parts.length === 1 && linePrefix.endsWith(' ')) {
                const section = parts[0];
                if (COMMAND_SPECS.hasOwnProperty(section)) {
                    const commands = (COMMAND_SPECS as any)[section];
                    return Object.keys(commands).map(command => {
                        const item = new vscode.CompletionItem(command, vscode.CompletionItemKind.Function);
                        const args = commands[command].map((arg: string[]) => `${arg[1]}: ${arg[0]}`).join(', ');
                        item.detail = `Arguments: ${args || 'none'}`;
                        item.insertText = command;
                        return item;
                    });
                }
            }

            return undefined;
        }
    }, ' ');

    context.subscriptions.push(
        playSoundCommand,
        openImageCommand,
        completionProvider,
        vscode.languages.registerHoverProvider('vegascript', new VegaHoverProvider()),
        vscode.languages.registerDefinitionProvider('vegascript', new VegaDefinitionProvider())
    );
}

export function deactivate() {}
