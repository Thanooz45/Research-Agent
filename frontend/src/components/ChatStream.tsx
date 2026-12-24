"use client";
import ReactMarkdown from "react-markdown";import rehypeSanitize from "rehype-sanitize";
export function ChatStream({answer}:{answer:string}){return <div className="answer"><ReactMarkdown rehypePlugins={[rehypeSanitize]}>{answer}</ReactMarkdown></div>}
