/**
 * @typedef {object} FunctionParameterProperty
 * @property {string} type
 * @property {string} [description]
 * @property {string[]} [enum]
 * @property {*} [items]
 */

/**
 * @typedef {object} FunctionParameters
 * @property {"object"} type
 * @property {Record<string, FunctionParameterProperty>} [properties]
 * @property {string[]} [required]
 */

/**
 * @typedef {object} FunctionDefinition
 * @property {string} name
 * @property {string} description
 * @property {FunctionParameters} [parameters]
 * @property {(args: Record<string, *>, ctx: FunctionContext) => Promise<*>|*} handler
 * @property {{ keywords?: string[], priority?: number }} [local] — hints for local fallback routing
 */

/**
 * @typedef {object} FunctionContext
 * @property {object} config
 * @property {import("express").Request} [request]
 * @property {() => object[]} [getProducts]
 * @property {string} [userMessage]
 * @property {Array<{role: string, content: string}>} [history]
 * @property {(lead: object) => void} [persistLead]
 */

/**
 * @typedef {object} ChatAttachment
 * @property {"image"|"text"|"binary"} kind
 * @property {string} name
 * @property {string} [mime]
 * @property {string} [dataUrl]
 * @property {string} [text]
 * @property {string} [note]
 */

module.exports = {};
