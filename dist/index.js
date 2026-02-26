#!/usr/bin/env node
"use strict";
/**
 * LPXPoly MCP Server
 * AI-powered Polymarket prediction market analysis
 * Pay per analysis in Bitcoin sats via Lightning
 */
Object.defineProperty(exports, "__esModule", { value: true });
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const LPXPOLY_URL = process.env.LPXPOLY_URL || "https://lpxpoly.com";
const LIGHTNINGPROX_URL = process.env.LIGHTNINGPROX_URL || "https://lightningprox.com";
const SPEND_TOKEN = process.env.LIGHTNINGPROX_SPEND_TOKEN || "";
if (!SPEND_TOKEN) {
    console.error("❌ LIGHTNINGPROX_SPEND_TOKEN environment variable is required");
    console.error("   Get a spend token at lightningprox.com — pay with Bitcoin Lightning");
    console.error("   Example: LIGHTNINGPROX_SPEND_TOKEN=your_token npx lpxpoly-mcp");
    process.exit(1);
}
// ============================================================================
// TOOL DEFINITIONS
// ============================================================================
const tools = [
    {
        name: "get_edge_opportunities",
        description: "Find mispriced Polymarket prediction markets where AI analysis disagrees with current market probability. Returns top edge opportunities with recommended positions.",
        inputSchema: {
            type: "object",
            properties: {
                min_edge: {
                    type: "number",
                    description: "Minimum edge percentage to include (default: 5)",
                    default: 5,
                },
                limit: {
                    type: "number",
                    description: "Maximum number of opportunities to return (default: 10)",
                    default: 10,
                },
            },
            required: [],
        },
    },
    {
        name: "analyze_market",
        description: "Get AI analysis of a specific Polymarket prediction market. Returns probability assessment, reasoning, and recommended position.",
        inputSchema: {
            type: "object",
            properties: {
                query: {
                    type: "string",
                    description: "Market question or search term (e.g. 'Fed rate cut March 2025', 'Trump approval rating')",
                },
            },
            required: ["query"],
        },
    },
    {
        name: "check_balance",
        description: "Check your LightningProx balance in sats. Required to pay for LPXPoly analyses.",
        inputSchema: {
            type: "object",
            properties: {},
            required: [],
        },
    },
    {
        name: "get_top_markets",
        description: "Get the most active Polymarket markets by volume with current probabilities.",
        inputSchema: {
            type: "object",
            properties: {
                limit: {
                    type: "number",
                    description: "Number of markets to return (default: 10)",
                    default: 10,
                },
                category: {
                    type: "string",
                    description: "Filter by category (politics, crypto, sports, economics, etc.)",
                },
            },
            required: [],
        },
    },
];
// ============================================================================
// API HELPERS
// ============================================================================
async function callLPXPoly(endpoint, body) {
    const res = await fetch(`${LPXPOLY_URL}${endpoint}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Spend-Token": SPEND_TOKEN,
        },
        body: JSON.stringify(body),
    });
    if (!res.ok) {
        if (res.status === 402) {
            throw new Error(`Insufficient balance. Top up at ${LIGHTNINGPROX_URL} with Bitcoin Lightning.`);
        }
        const err = await res.text();
        throw new Error(`LPXPoly API error (${res.status}): ${err}`);
    }
    return res.json();
}
async function getBalance() {
    const res = await fetch(`${LIGHTNINGPROX_URL}/v1/balance`, {
        headers: { "X-Spend-Token": SPEND_TOKEN },
    });
    if (!res.ok)
        throw new Error(`Failed to fetch balance: ${res.statusText}`);
    return res.json();
}
// ============================================================================
// MCP SERVER
// ============================================================================
const server = new index_js_1.Server({ name: "lpxpoly", version: "1.0.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => {
    return { tools };
});
server.setRequestHandler(types_js_1.CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
        switch (name) {
            case "get_edge_opportunities": {
                const { min_edge, limit } = args;
                const result = await callLPXPoly("/api/analyze", {
                    type: "edge",
                    min_edge: min_edge || 5,
                    limit: limit || 10,
                });
                const opportunities = result.opportunities || result;
                if (!opportunities?.length) {
                    return {
                        content: [{ type: "text", text: "No edge opportunities found at this time." }],
                    };
                }
                const formatted = opportunities
                    .map((o, i) => `${i + 1}. ${o.question || o.market}\n   Market: ${(o.market_prob * 100).toFixed(1)}% | AI: ${(o.ai_prob * 100).toFixed(1)}% | Edge: ${(o.edge * 100).toFixed(1)}%\n   Recommendation: ${o.recommendation || (o.ai_prob > o.market_prob ? "YES" : "NO")}`)
                    .join("\n\n");
                return {
                    content: [
                        {
                            type: "text",
                            text: `📊 LPXPoly Edge Opportunities\n\n${formatted}\n\n⚡ Powered by LPXPoly | lpxpoly.com`,
                        },
                    ],
                };
            }
            case "analyze_market": {
                const { query } = args;
                const result = await callLPXPoly("/api/analyze", {
                    type: "market",
                    query,
                });
                return {
                    content: [
                        {
                            type: "text",
                            text: [
                                `📊 Market Analysis: ${query}`,
                                ``,
                                result.analysis || result.response || JSON.stringify(result, null, 2),
                                ``,
                                `⚡ Powered by LPXPoly | lpxpoly.com`,
                            ].join("\n"),
                        },
                    ],
                };
            }
            case "check_balance": {
                const balance = await getBalance();
                return {
                    content: [
                        {
                            type: "text",
                            text: [
                                `⚡ LightningProx Balance`,
                                `Balance: ${balance.balance_sats} sats`,
                                `Estimated analyses remaining: ~${Math.floor(balance.balance_sats / 50)}`,
                                ``,
                                balance.balance_sats > 0
                                    ? `✅ Ready for market analysis`
                                    : `⚠️  No balance. Top up at ${LIGHTNINGPROX_URL}`,
                            ].join("\n"),
                        },
                    ],
                };
            }
            case "get_top_markets": {
                const { limit, category } = args;
                const result = await callLPXPoly("/api/markets", {
                    limit: limit || 10,
                    category,
                });
                const markets = result.markets || result;
                if (!markets?.length) {
                    return {
                        content: [{ type: "text", text: "No markets found." }],
                    };
                }
                const formatted = markets
                    .map((m, i) => `${i + 1}. ${m.question}\n   Probability: ${(m.probability * 100).toFixed(1)}% | Volume: $${(m.volume || 0).toLocaleString()}`)
                    .join("\n\n");
                return {
                    content: [
                        {
                            type: "text",
                            text: `📊 Top Polymarket Markets\n\n${formatted}\n\n⚡ Powered by LPXPoly | lpxpoly.com`,
                        },
                    ],
                };
            }
            default:
                throw new Error(`Unknown tool: ${name}`);
        }
    }
    catch (error) {
        return {
            content: [{ type: "text", text: `❌ Error: ${error.message}` }],
            isError: true,
        };
    }
});
// ============================================================================
// START
// ============================================================================
async function main() {
    const transport = new stdio_js_1.StdioServerTransport();
    await server.connect(transport);
    console.error(`✅ LPXPoly MCP Server running | Token: ${SPEND_TOKEN.slice(0, 8)}...`);
}
main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map