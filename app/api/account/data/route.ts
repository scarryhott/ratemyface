import { NextRequest, NextResponse } from "next/server";
import { currentSupabaseUser } from "../../../../lib/supabaseAuth";
import { readCustomerAccountData, saveCustomerPreferences } from "../../../../lib/customerAccountData";
import { databaseConfigured } from "../../../../lib/db";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers={"Cache-Control":"private, no-store",Vary:"Authorization"};
function reply(body:unknown,status=200){return NextResponse.json(body,{status,headers});}
export async function GET(request:NextRequest){
  try {
    const user=await currentSupabaseUser(request);
    if(!user)return reply({ok:false,error:"oauth_required"},401);
    if(!databaseConfigured())return reply({ok:false,error:"service_unavailable"},503);
    return reply(await readCustomerAccountData(user.id));
  }catch{return reply({ok:false,error:"account_data_unavailable"},503);}
}
export async function PATCH(request:NextRequest){
  try {
    const user=await currentSupabaseUser(request);
    if(!user)return reply({ok:false,error:"oauth_required"},401);
    if(!databaseConfigured())return reply({ok:false,error:"service_unavailable"},503);
    const text=await request.text();
    if(text.length>20000)return reply({ok:false,error:"invalid_preferences"},400);
    let body:unknown;try{body=JSON.parse(text);}catch{return reply({ok:false,error:"invalid_preferences"},400);}
    const result=await saveCustomerPreferences(user.id,body,"website");
    return reply(result,result.ok?200:400);
  }catch{return reply({ok:false,error:"account_data_unavailable"},503);}
}
