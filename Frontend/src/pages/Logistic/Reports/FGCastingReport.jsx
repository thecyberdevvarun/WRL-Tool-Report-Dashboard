import { useState } from "react";
import ExportButton from "../../../components/ui/ExportButton";
import InputField from "../../../components/ui/InputField";
import DateTimePicker from "../../../components/ui/DateTimePicker";
import axios from "axios";
import toast from "react-hot-toast";
import { baseURL } from "../../../assets/assets";

import {
  ReportPage,
  FilterCard,
  QueryButton,
  ReportContainer,
  SectionBar,
  PanelLoader,
  EmptyRow,
  tableCls,
  thCls,
  trCls,
  tdIndex,
  tdStrong,
  tdMono,
  tdText,
  tdDate,
} from "../../../components/ui/OverviewReportUI";

const initialCastingState = {
  vehicleNo: "",
  lrNo: "",
  transporter: "",
  location: "",
  sealNo: "",
  driverPhNo: "",
  invoiceNo: "",
  date: "",
};

const FGCastingReport = () => {
  const [loading, setLoading] = useState(false);
  const [serialNumber, setSerialNumber] = useState("");
  const [fetchFgCastingData, setFetchFgCastingData] = useState([]);
  const [castingDetails, setCastingDetails] = useState(initialCastingState);

  const fetchFgCastingDataBySession = async () => {
    if (!serialNumber) {
      toast.error("Please enter a Session ID or FG Serial Number.");
      return;
    }
    try {
      setLoading(true);
      const res = await axios.get(`${baseURL}dispatch/fg-casting`, {
        params: { searchValue: serialNumber },
      });
      const data = res?.data?.data;
      setFetchFgCastingData(data || []);
    } catch (error) {
      console.error("Failed to fetch Fg Casting data:", error);
      toast.error("Failed to fetch Fg Casting data");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setSerialNumber("");
    setFetchFgCastingData([]);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setCastingDetails((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleCastingData = () => {
    toast.success("Casting data logged to console");
    setCastingDetails(initialCastingState);
  };

  const handleQuery = () => {
    fetchFgCastingDataBySession();
    handleCastingData();
  };

  return (
    <ReportPage
      title="FG Casting Report"
      subtitle="Serial lookup and casting/shipment details"
      stats={[
        {
          label: "Records",
          value: fetchFgCastingData.length,
          color: "blue",
        },
      ]}
    >
      <FilterCard>
        <div className="min-w-60 flex-1">
          <InputField
            label="Session ID / FG Serial No."
            type="text"
            placeholder="Enter Session ID or FG Serial Number"
            name="serialNumber"
            value={serialNumber}
            onChange={(e) => setSerialNumber(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2 pb-0.5 flex-wrap">
          <QueryButton onClick={handleQuery} loading={loading} />
          <button
            onClick={handleClearFilters}
            disabled={loading}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer bg-white text-slate-600 border border-slate-200 hover:border-blue-300 hover:text-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Clear Filter
          </button>
        </div>
      </FilterCard>

      <FilterCard title="Casting Details">
        <div className="w-full grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <InputField
            label="Vehicle No."
            type="text"
            placeholder="Enter details"
            name="vehicleNo"
            value={castingDetails.vehicleNo}
            onChange={handleChange}
          />
          <InputField
            label="Lr No."
            type="text"
            placeholder="Enter details"
            name="lrNo"
            value={castingDetails.lrNo}
            onChange={handleChange}
          />
          <InputField
            label="Transporter"
            type="text"
            placeholder="Enter details"
            name="transporter"
            value={castingDetails.transporter}
            onChange={handleChange}
          />
          <InputField
            label="Location"
            type="text"
            placeholder="Enter details"
            name="location"
            value={castingDetails.location}
            onChange={handleChange}
          />
          <InputField
            label="Seal No."
            type="text"
            placeholder="Enter details"
            name="sealNo"
            value={castingDetails.sealNo}
            onChange={handleChange}
          />
          <InputField
            label="Driver Ph. No."
            type="text"
            placeholder="Enter details"
            name="driverPhNo"
            value={castingDetails.driverPhNo}
            onChange={handleChange}
          />
          <InputField
            label="Invoice No."
            type="text"
            placeholder="Enter details"
            name="invoiceNo"
            value={castingDetails.invoiceNo}
            onChange={handleChange}
          />
          <DateTimePicker
            label="Date"
            name="date"
            value={castingDetails.date}
            onChange={handleChange}
          />
        </div>
      </FilterCard>

      <ReportContainer>
        <SectionBar
          title="Casting Records"
          right={
            <>
              <span className="text-[11px] text-slate-400">
                {fetchFgCastingData.length} records
              </span>
              {fetchFgCastingData.length > 0 && (
                <ExportButton
                  data={fetchFgCastingData.map((item) => ({
                    ModelName: item.ModelName,
                    Serial: item.FG_Serial,
                    AssetCode: item.AssetCode,
                    CustomerQR: item.CustomerQR,
                    "NFC Inner UID": item.NFCID,
                    "NFC Outer MAC": item.NFCID2 ?? "",
                    CreatedOn:
                      item.CreatedOn?.replace("T", " ").replace("Z", "") || "",
                  }))}
                  filename={`${serialNumber}_`}
                />
              )}
            </>
          }
        />
        <div className="flex-1 min-h-0 min-w-0 overflow-auto">
          {loading ? (
            <PanelLoader />
          ) : (
            <table className={tableCls}>
              <thead>
                <tr className="bg-slate-100">
                  {[
                    "Sr. No.",
                    "Model",
                    "Serial",
                    "Asset Code",
                    "Customer QR",
                    "NFC Inner UID",
                    "NFC Outer MAC",
                    "Created On",
                  ].map((h) => (
                    <th key={h} className={thCls}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fetchFgCastingData.length > 0 ? (
                  fetchFgCastingData.map((item, index) => (
                    <tr key={index} className={trCls}>
                      <td className={tdIndex}>{index + 1}</td>
                      <td className={tdStrong}>{item.ModelName}</td>
                      <td className={tdMono}>{item.FG_Serial}</td>
                      <td className={tdText}>{item.AssetCode}</td>
                      <td className={tdText}>{item.CustomerQR}</td>
                      <td className={tdText}>{item.NFCID}</td>
                      <td className={tdText}>{item.NFCID2}</td>
                      <td className={tdDate}>
                        {item.CreatedOn?.replace("T", " ").replace("Z", "")}
                      </td>
                    </tr>
                  ))
                ) : (
                  <EmptyRow
                    colSpan={8}
                    message="No data found. Enter a Session ID or FG serial and click Query."
                  />
                )}
              </tbody>
            </table>
          )}
        </div>
      </ReportContainer>
    </ReportPage>
  );
};

export default FGCastingReport;
