import { CodalClient } from "./codal-client";
function assert(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message);}
const searchPayload={Total:1,Page:1,Letters:[{
 TracingNo:123,Symbol:"فولاد",CompanyName:"فولاد مبارکه",Title:"گزارش فعالیت ماهانه",
 SentDateTime:"1405/09/30 12:00:00",PublishDateTime:"1405/09/30 12:00:00",
 LetterCode:"58",Url:"/Reports/Decision.aspx?LetterSerial=abc&rt=0",
 HasPdf:true,PdfUrl:"/DownloadFile.aspx?hs=abc",HasExcel:true,ExcelUrl:"/excel.xlsx",
 HasHtml:true,HasAttachment:false,UnderSupervision:false,
}]};
const html=`<html><body><span id="ctl00_pPriceNote">ارقام به میلیون ریال</span>
<select name="ctl00$ddlTable"><option value="-1">همه</option><option value="1">سود و زیان</option></select>
<script>var datasource = {"title_Fa":"صورت‌های مالی","period":6,"periodEndToDate":"1405/06/31","isAudited":false,"sheets":[{"title_Fa":"سود و زیان","tables":[{"title_Fa":"فروش","cells":[{"rowSequence":0,"columnSequence":0,"value":"شرح","isVisible":true},{"rowSequence":0,"columnSequence":1,"value":"مبلغ","isVisible":true},{"rowSequence":1,"columnSequence":0,"value":"درآمد","isVisible":true},{"rowSequence":1,"columnSequence":1,"value":"1000","isVisible":true}]}]}]};</script></body></html>`;
let calls=0;
const client=new CodalClient({minIntervalMs:0,fetcher:async(url)=>{
 calls++;
 if(url.includes("/v2/q")&&url.includes("TracingNo=123")) return new Response(JSON.stringify(searchPayload),{status:200,headers:{"Content-Type":"application/json"}});
 if(url.includes("/v2/q")) return new Response(JSON.stringify(searchPayload),{status:200,headers:{"Content-Type":"application/json"}});
 if(url.includes("Decision.aspx")) return new Response(html,{status:200});
 return new Response("missing",{status:404});
}});
async function run(){
 const search=await client.searchLetters({symbol:"فولاد"});
 assert(search.status==="ok"&&search.letters[0].tracingNo===123,"search should normalize Codal letters");
 assert(search.letters[0].pdfUrl?.includes("DownloadFile.aspx"),"PDF link should be made absolute");
 const detail=await client.readLetter(123);
 assert(detail?.status==="ok"&&detail.reportTitle==="صورت‌های مالی","letter page should parse datasource metadata");
 assert(detail.tables[0].rows[1]==="درآمد | 1000","financial table rows should be normalized");
 assert(detail.unitNote==="ارقام به میلیون ریال","unit note must be retained");
 const blocked=new CodalClient({minIntervalMs:0,fetcher:async()=>new Response("blocked",{status:429})});
 const result=await blocked.searchLetters({symbol:"فولاد"});
 assert(result.status==="blocked"&&result.error?.includes("۴۲۹"),"HTTP 429 should stop automatic retries");
 const geo=new CodalClient({minIntervalMs:0,fetcher:async()=>new Response("forbidden",{status:403})});
 const geoResult=await geo.searchLetters({symbol:"فولاد"});
 assert(geoResult.status==="blocked"&&geoResult.error?.includes("جغرافیایی"),"HTTP 403 should explain regional/access restrictions");
 let invalid=false;try{await client.searchLetters({symbol:"فولاد",fromDate:"2026-12-23"});}catch{invalid=true;}
 assert(invalid,"Gregorian date should not be accepted as a Jalali date");
 assert(calls===3,"search cache should avoid duplicate calls when reading a letter");
 console.log("Codal client tests passed");
}
void run();
