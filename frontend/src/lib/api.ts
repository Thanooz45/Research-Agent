const configuredBase=process.env.NEXT_PUBLIC_API_BASE_URL??"http://localhost:8000";
const baseUrl=new URL(configuredBase);
if(typeof window!=="undefined"&&["localhost","127.0.0.1"].includes(baseUrl.hostname)&&!["localhost","127.0.0.1"].includes(window.location.hostname))baseUrl.hostname=window.location.hostname;
const base=baseUrl.origin;
export const authHeaders=()=>({Authorization:`Bearer ${localStorage.getItem("verifylens-key")||"local-dev-secret-change-me-32-chars"}`});
export class ApiError extends Error { constructor(message: string, readonly status: number) { super(message); this.name = "ApiError"; } }
export async function api<T>(path:string,init:RequestInit={}):Promise<T>{const response=await fetch(`${base}${path}`,{...init,headers:{...authHeaders(),...(init.headers||{})}});if(!response.ok){const body=await response.text();let message=body||response.statusText;try{const parsed=JSON.parse(body) as {detail?:unknown};if(typeof parsed.detail==="string")message=parsed.detail;}catch{}throw new ApiError(message,response.status);}return response.status===204?undefined as T:response.json();}
export {base};
