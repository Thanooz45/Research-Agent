import type {Metadata} from "next";import "./style.css";
export const metadata:Metadata={title:"VerifyLens · Research with receipts",description:"Evidence based research and fact checking"};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
