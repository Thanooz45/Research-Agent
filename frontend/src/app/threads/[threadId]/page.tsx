"use client";
import {useParams} from "next/navigation";
import {Workspace} from "../../../components/Workspace";
export default function ThreadPage(){const params=useParams<{threadId:string}>();return <Workspace initialThreadId={params.threadId}/>}
