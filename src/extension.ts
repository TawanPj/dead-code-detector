import * as vscode from 'vscode';

// collection สำหรับเก็บ warning
const diagnostics = vscode.languages.createDiagnosticCollection("deadcode");

// status bar counter
let statusBar: vscode.StatusBarItem;

// report storage
const deadCodeReport: Map<string, string[]> = new Map();

export function activate(context: vscode.ExtensionContext) {

    statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
    statusBar.text = "Dead Code: 0";
    statusBar.show();

    if (vscode.window.activeTextEditor) {
        analyzeDeadCode(vscode.window.activeTextEditor.document);
    }

    vscode.workspace.onDidOpenTextDocument(analyzeDeadCode);

    vscode.workspace.onDidChangeTextDocument((event) => {
        analyzeDeadCode(event.document);
    });

    const scanCommand = vscode.commands.registerCommand(
        "deadcode.scanWorkspace",
        () => {
            scanWorkspace();
        }
    );

    const reportCommand = vscode.commands.registerCommand(
        "deadcode.showReport",
        () => {
            showDeadCodeReport();
        }
    );

    context.subscriptions.push(scanCommand);
    context.subscriptions.push(reportCommand);
    context.subscriptions.push(diagnostics);
    context.subscriptions.push(statusBar);

    vscode.languages.registerCodeActionsProvider(
        ["python", "java"],
        new DeadCodeFixProvider(),
        { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }
    );

    vscode.languages.registerCodeActionsProvider(
        ["python", "java"],
        new DeadCodeCommentFixProvider(),
        { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }
    );
}

function analyzeDeadCode(document: vscode.TextDocument) {

    if (document.languageId === "python") {
        analyzePython(document);
    }

    if (document.languageId === "java") {
        analyzeJava(document);
    }
}

// ---------- PYTHON ----------

function analyzePython(document: vscode.TextDocument) {

    const text = document.getText();
    const diagnosticsList: vscode.Diagnostic[] = [];

    detectDeadVariables(document, text, /(\w+)\s*=/g, 1, diagnosticsList);
    detectUnusedImports(document, text, diagnosticsList);
    detectUnusedFunctions(document, text, diagnosticsList);

    diagnostics.set(document.uri, diagnosticsList);

    deadCodeReport.set(
        document.fileName,
        diagnosticsList.map(d => d.message)
    );

    updateCounter(diagnosticsList.length);
}

// ---------- JAVA ----------

function analyzeJava(document: vscode.TextDocument) {

    const text = document.getText();
    const diagnosticsList: vscode.Diagnostic[] = [];

    const regex = /(int|double|String|boolean)\s+(\w+)/g;

    detectDeadVariables(document, text, regex, 2, diagnosticsList);
    detectUnusedJavaMethods(document, text, diagnosticsList);

    diagnostics.set(document.uri, diagnosticsList);

    deadCodeReport.set(
        document.fileName,
        diagnosticsList.map(d => d.message)
    );

    updateCounter(diagnosticsList.length);
}

// ---------- IGNORE CHECK ----------

function hasIgnoreComment(line: string): boolean {
    return line.includes("deadcode-ignore");
}

// ---------- VARIABLE DETECTOR ----------

function detectDeadVariables(
    document: vscode.TextDocument,
    text: string,
    regex: RegExp,
    variableIndex: number,
    diagnosticsList: vscode.Diagnostic[]
) {

    let match;

    while ((match = regex.exec(text)) !== null) {

        const variable = match[variableIndex];

        const line = document.lineAt(document.positionAt(match.index).line).text;

        if (hasIgnoreComment(line)) {
            continue;
        }

        const usageRegex = new RegExp(`\\b${variable}\\b`, "g");
        const usageCount = (text.match(usageRegex) || []).length;

        if (usageCount === 1) {

            const start = document.positionAt(match.index);
            const end = document.positionAt(match.index + variable.length);

            const range = new vscode.Range(start, end);

            const diagnostic = new vscode.Diagnostic(
                range,
                `Variable '${variable}' is declared but never used.`,
                vscode.DiagnosticSeverity.Warning
            );

            diagnostic.code = "dead-variable";

            diagnosticsList.push(diagnostic);
        }
    }
}

// ---------- UNUSED IMPORT ----------

function detectUnusedImports(
    document: vscode.TextDocument,
    text: string,
    diagnosticsList: vscode.Diagnostic[]
) {

    const regex = /import\s+(\w+)/g;
    let match;

    while ((match = regex.exec(text)) !== null) {

        const module = match[1];

        const line = document.lineAt(document.positionAt(match.index).line).text;

        if (hasIgnoreComment(line)) {
            continue;
        }

        const usageRegex = new RegExp(`\\b${module}\\b`, "g");
        const usageCount = (text.match(usageRegex) || []).length;

        if (usageCount === 1) {

            const start = document.positionAt(match.index);
            const end = document.positionAt(match.index + module.length);

            const range = new vscode.Range(start, end);

            const diagnostic = new vscode.Diagnostic(
                range,
                `Import '${module}' is never used.`,
                vscode.DiagnosticSeverity.Warning
            );

            diagnostic.code = "unused-import";

            diagnosticsList.push(diagnostic);
        }
    }
}

// ---------- UNUSED FUNCTION ----------

function detectUnusedFunctions(
    document: vscode.TextDocument,
    text: string,
    diagnosticsList: vscode.Diagnostic[]
) {

    const regex = /def\s+(\w+)\s*\(/g;
    let match;

    while ((match = regex.exec(text)) !== null) {

        const func = match[1];

        const line = document.lineAt(document.positionAt(match.index).line).text;

        if (hasIgnoreComment(line)) {
            continue;
        }

        const usageRegex = new RegExp(`\\b${func}\\b`, "g");
        const usageCount = (text.match(usageRegex) || []).length;

        if (usageCount === 1) {

            const start = document.positionAt(match.index);
            const end = document.positionAt(match.index + func.length);

            const range = new vscode.Range(start, end);

            const diagnostic = new vscode.Diagnostic(
                range,
                `Function '${func}' is defined but never used.`,
                vscode.DiagnosticSeverity.Warning
            );

            diagnostic.code = "unused-function";

            diagnosticsList.push(diagnostic);
        }
    }
}

// ---------- JAVA METHOD DETECTOR ----------

function detectUnusedJavaMethods(
    document: vscode.TextDocument,
    text: string,
    diagnosticsList: vscode.Diagnostic[]
) {

    const regex = /(public|private|protected)?\s*(static)?\s*(void|int|double|String|boolean)\s+(\w+)\s*\(/g;

    let match;

    while ((match = regex.exec(text)) !== null) {

        const method = match[4];

        if (method === "main") continue;

        const usageRegex = new RegExp(`\\b${method}\\b`, "g");
        const usageCount = (text.match(usageRegex) || []).length;

        if (usageCount === 1) {

            const start = document.positionAt(match.index);
            const end = document.positionAt(match.index + method.length);

            const range = new vscode.Range(start, end);

            const diagnostic = new vscode.Diagnostic(
                range,
                `Java method '${method}' is declared but never used.`,
                vscode.DiagnosticSeverity.Warning
            );

            diagnostic.code = "unused-java-method";

            diagnosticsList.push(diagnostic);
        }
    }
}

// ---------- COUNTER ----------

function updateCounter(count: number) {
    statusBar.text = `Dead Code: ${count}`;
}

// ---------- REPORT ----------

function showDeadCodeReport() {

    let report = "Dead Code Report\n\n";
    let hasIssues = false;

    deadCodeReport.forEach((issues, file) => {

        if (issues.length === 0) return;

        hasIssues = true;

        report += file + "\n";

        for (const issue of issues) {
            report += " - " + issue + "\n";
        }

        report += "\n";
    });

    if (!hasIssues) {
        vscode.window.showInformationMessage("ไม่พบ Dead Code ในระบบ", { modal: true });
        return;
    }

    vscode.window.showInformationMessage(report, { modal: true });
}

// ---------- QUICK FIX REMOVE ----------

class DeadCodeFixProvider implements vscode.CodeActionProvider {

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range,
    context: vscode.CodeActionContext
): vscode.CodeAction[] {

    return context.diagnostics.map(diag => {
        const fix = new vscode.CodeAction(
            "Remove unused code",
            vscode.CodeActionKind.QuickFix
        );

        fix.edit = new vscode.WorkspaceEdit();
        fix.edit.delete(document.uri, diag.range); // ✅ ใช้ diag.range

        fix.diagnostics = [diag];

        return fix;
    });
}
}

// ---------- QUICK FIX COMMENT ----------

class DeadCodeCommentFixProvider implements vscode.CodeActionProvider {

    provideCodeActions(
        document: vscode.TextDocument,
        range: vscode.Range,
        context: vscode.CodeActionContext
    ) {

        const actions: vscode.CodeAction[] = [];

        for (const diagnostic of context.diagnostics) {

            const fix = new vscode.CodeAction(
                "Add dead code comment",
                vscode.CodeActionKind.QuickFix
            );

            const edit = new vscode.WorkspaceEdit();

            const line = document.lineAt(diagnostic.range.start.line);

            let comment = "";

            if (document.languageId === "python") {
                comment = `  # DEAD CODE: ${diagnostic.message}`;
            } else {
                comment = `  // DEAD CODE: ${diagnostic.message}`;
            }

            const newText = line.text + comment;

            edit.replace(document.uri, line.range, newText);

            fix.edit = edit;
            fix.diagnostics = [diagnostic];

            actions.push(fix);
        }

        return actions;
    }
}

// ---------- SCAN WORKSPACE ----------

async function scanWorkspace() {

    const files = await vscode.workspace.findFiles("**/*.{py,java}");

    for (const file of files) {

        const document = await vscode.workspace.openTextDocument(file);

        analyzeDeadCode(document);
    }

    vscode.window.showInformationMessage("Workspace scan complete");
}

export function deactivate() {}