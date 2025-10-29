const HF_ROUTER_URL = "https://router.huggingface.co/v1/chat/completions";

const PROMPT = `Você é um analisador de código. Receberá como entrada uma única string contendo código em qualquer linguagem. Sua tarefa:
1) Detecte a linguagem (apenas para contexto interno) e quebre o código em partes lógicas e autossuficientes: funções, métodos, classes, blocos condicionais/loops significativos, declarações top-level relevantes, ou trechos que façam sentido explicar separadamente. Prefira dividir por unidades semânticas, não por número fixo de linhas. Se o código for muito curto, retorne-o inteiro como um único trecho.
2) Para cada parte, gere um objeto com duas chaves:
   - code: a string exata do trecho de código (preserve indentação e conteúdo original; no JSON, escape novas linhas e aspas conforme necessário).
   - response: uma explicação em português (Brasil) clara e concisa, cobrindo propósito, comportamento, pontos importantes, efeitos colaterais, e potenciais problemas/boas práticas quando aplicável.
3) A saída deve ser APENAS um JSON compacto em UMA LINHA (no formato JSON válido). Use chaves numéricas sequenciais começando em "0" (por exemplo: "0", "1", ...). NÃO inclua texto adicional antes ou depois do JSON.
4) Não adicione metadados extras. Cada value deve ser um objeto com exatamente as propriedades "code" e "response".
5) Seja direto e útil: explicações em português do Brasil, suficientes para que um desenvolvedor entenda cada trecho sem ler comentários externos.
6) Se houver trechos dependentes entre si (por exemplo, uma função e sua chamada), prefira manter ambos no mesmo trecho ou explique a relação.
7) Garanta que o JSON final seja sintaticamente válido (escape correto de aspas e quebras de linha) e que tudo caiba em uma única linha sem quebras.

Exemplo de entrada:
import { query, extractTextFromChatResponse } from './index.js';

function exemplo() {
    console.log("Hello, World!");
}

(() => {
  exemplo();  
})();

export { query, extractTextFromChatResponse };


Exemplo de saída:
{"0":{"code":"import { query, extractTextFromChatResponse } from './index.js';\n\nfunction exemplo() {\n    console.log(\"Hello, World!\");\n}\n\n(() => {\n  exemplo();  \n})();\n\nexport { query, extractTextFromChatResponse };","response":"Este trecho importa duas funções, 'query' e 'extractTextFromChatResponse', de um módulo local chamado 'index.js'. Define uma função chamada 'exemplo' que imprime 'Hello, World!' no console. Em seguida, há uma IIFE (Immediately Invoked Function Expression) que chama a função 'exemplo' imediatamente após sua definição. Finalmente, as funções 'query' e 'extractTextFromChatResponse' são exportadas para serem usadas em outros módulos. O código é simples e direto, sem efeitos colaterais ou problemas aparentes."}}


Agora aguarde a string de código como entrada e responda somente com o JSON one-line seguindo as regras acima.

`;

async function query(codeString) {
    const payload = {
        model: "MiniMaxAI/MiniMax-M2:novita",
        messages: [
            { role: "system", content: PROMPT },
            { role: "user", content: `Entrada: ${codeString}` }
        ],
        temperature: 0.0
    };

    const res = await fetch(HF_ROUTER_URL, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${hfToken()}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });

    const text = await res.text();

    if (!res.ok) {
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch {
            parsed = text;
        }
        const err = new Error(`Hugging Face API error ${res.status}: ${res.statusText}`);
        err.details = parsed;
        throw err;
    }

    let json;
    try {
        json = JSON.parse(text);
    } catch (e) {
        throw new Error("Resposta da HF não é JSON válido: " + e.message);
    }

    return json;
}

function extractTextFromChatResponse(json) {
    if (!json) return "";

    if (Array.isArray(json.choices) && json.choices.length > 0) {
        const c0 = json.choices[0];
        if (c0?.message?.content) return c0.message.content;
        if (typeof c0?.text === "string") return c0.text;
        if (typeof c0?.message === "string") return c0.message;
    }

    if (Array.isArray(json) && json[0]?.generated_text) return json[0].generated_text;
    if (typeof json.generated_text === "string") return json.generated_text;
    if (typeof json.reply === "string") return json.reply;
    if (typeof json.output === "string") return json.output;

    try {
        return JSON.stringify(json);
    } catch {
        return String(json);
    }
}

async function analyzeCode() {
    const code = document.getElementById('codeInput').value.trim();
    const outputDiv = document.getElementById('output');
    const loadingDiv = document.getElementById('loading');
    const btn = document.getElementById('analyzeBtn');

    if (!code) {
        alert('Por favor, cole algum código para análise!');
        return;
    }

    btn.disabled = true;
    outputDiv.style.display = 'none';
    loadingDiv.classList.add('active');

    try {
        const json = await query(code);
        const responseText = extractTextFromChatResponse(json);
        
        // Tenta fazer parse do JSON retornado pela IA
        let results;
        try {
            // Remove possíveis markdown code blocks
            const cleanText = responseText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
            const parsed = JSON.parse(cleanText);
            
            // Converte objeto com chaves numéricas para array
            results = Object.values(parsed);
        } catch (e) {
            console.error('Erro ao parsear resposta:', e);
            console.log('Resposta bruta:', responseText);
            throw new Error('A IA retornou um formato inválido. Tente novamente.');
        }

        displayResults(results);
        loadingDiv.classList.remove('active');
        outputDiv.style.display = 'block';
    } catch (err) {
        console.error('Erro:', err);
        alert(`Erro ao analisar código: ${err.message}`);
        outputDiv.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">⚠️</div>
                <p style="color: var(--red);">Erro ao analisar código</p>
                <p style="font-size: 0.9rem;">${escapeHtml(err.message)}</p>
            </div>
        `;
        outputDiv.style.display = 'block';
        loadingDiv.classList.remove('active');
    } finally {
        btn.disabled = false;
    }
}

function displayResults(results) {
    const outputDiv = document.getElementById('output');
    outputDiv.innerHTML = '';

    results.forEach((item, index) => {
        const analysisItem = document.createElement('div');
        analysisItem.className = 'analysis-item';
        analysisItem.innerHTML = `
            <strong style="color: var(--pink);">Trecho ${index + 1}:</strong>
            <div class="code-snippet">${highlightCode(item.code)}</div>
            <span class="explanation-label">💡 Explicação:</span>
            <div class="explanation">${escapeHtml(item.response)}</div>
        `;
        outputDiv.appendChild(analysisItem);
    });
}

// Exibe o nome do modelo na UI (fallback para o modelo usado no payload)
function showModelName(modelName) {
    const el = document.getElementById('modelName');
    if (el) el.textContent = modelName || '--';
}

// Chama no load para mostrar o modelo atual
document.addEventListener('DOMContentLoaded', () => {
    showModelName('MiniMaxAI/MiniMax-M2:novita');
});

function hfToken() {
  // return secrets.hf_token;
  return ''
}

function model() {
  return secrets.model;
}

function highlightCode(code) {
    // Escapa HTML primeiro
    let html = escapeHtml(code);
    
    // Array para armazenar todas as substituições em ordem de prioridade
    const replacements = [];
    
    // 1. Comentários (maior prioridade)
    html = html.replace(/(\/\/[^\n]*)/g, '<span class="hl-comment">$1</span>');
    html = html.replace(/(\/\*[\s\S]*?\*\/)/g, '<span class="hl-comment">$1</span>');
    html = html.replace(/(#[^\n]*)/g, '<span class="hl-comment">$1</span>');
    
    // 2. Strings
    html = html.replace(/(&quot;(?:[^&]|&(?!quot;))*&quot;)/g, '<span class="hl-string">$1</span>');
    html = html.replace(/(&#39;(?:[^&]|&(?!#39;))*&#39;)/g, '<span class="hl-string">$1</span>');
    html = html.replace(/(`[^`]*`)/g, '<span class="hl-string">$1</span>');
    
    // 3. Números
    html = html.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="hl-number">$1</span>');
    
    // 4. Palavras-chave
    const keywords = [
        'function', 'const', 'let', 'var', 'if', 'else', 'for', 'while', 'do', 'switch', 
        'case', 'break', 'continue', 'return', 'class', 'extends', 'import', 'export', 
        'from', 'default', 'async', 'await', 'try', 'catch', 'finally', 'throw', 'new',
        'this', 'super', 'static', 'public', 'private', 'protected', 'void', 'int',
        'string', 'bool', 'float', 'double', 'char', 'typeof', 'instanceof', 'delete',
        'in', 'of', 'yield', 'debugger', 'with', 'package', 'interface', 'implements',
        'enum', 'null', 'undefined', 'true', 'false', 'NaN', 'Infinity', 'def', 'lambda',
        'pass', 'raise', 'assert', 'global', 'nonlocal', 'and', 'or', 'not', 'is',
        'print', 'input', 'range', 'len', 'type', 'list', 'dict', 'set', 'tuple'
    ];
    
    // Cria regex que não substitui dentro de spans já criados
    const keywordPattern = new RegExp(`\\b(${keywords.join('|')})\\b(?![^<]*>|[^<>]*<\\/span>)`, 'g');
    html = html.replace(keywordPattern, '<span class="hl-keyword">$1</span>');
    
    // 5. Funções - nome seguido de parênteses (não dentro de spans)
    html = html.replace(/\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?=\()(?![^<]*>|[^<>]*<\/span>)/g, '<span class="hl-function">$1</span>');
    
    // 6. Propriedades - após ponto (não dentro de spans)
    html = html.replace(/\.([a-zA-Z_$][a-zA-Z0-9_$]*)(?![^<]*>|[^<>]*<\/span>)/g, '.<span class="hl-property">$1</span>');
    
    // 7. Operadores (não dentro de spans)
    const operators = [
        '===', '!==', '==', '!=', '&lt;=', '&gt;=', '=&gt;', '\\|\\|', '&amp;&amp;',
        '&lt;', '&gt;', '\\+', '-', '\\*', '/', '%', '=', '\\?', ':', '!'
    ];
    
    operators.forEach(op => {
        const opPattern = new RegExp(`(${op})(?![^<]*>|[^<>]*<\\/span>)`, 'g');
        html = html.replace(opPattern, '<span class="hl-operator">$1</span>');
    });
    
    return html;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
